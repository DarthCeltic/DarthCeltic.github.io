"""Publish one verified public MathCase main commit: copy its served board files, then pin them.

The served files are the ones visitor/SERVED-ASSETS.json lists at that commit. They are
read from Git objects at the commit, never from a working tree, and replace
mathcase/visitor/. The only rewrites on top are the board page's cache labels, the
engine's source revision and the engine's expected worker hash. A failure restores
every file this script changes.

--copy-only brings the committed board files up to date while keeping the committed
engine revision; publishing does not use it.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys
import tempfile

from sync_mathcase_visitor import SyncError, normalized_origin, run_git, source_entries, verify_commit

ROOT = Path(__file__).resolve().parents[1]
PIN_TESTS = (
    "tests/board_question_entry_browser.py",
    "tests/board_sidebar_browser.py",
    "tests/consecutive_questions_browser.py",
    "tests/coverage_map_test.py",
    "tests/visitor_native_recovery_browser.py",
)
# Files outside mathcase/visitor/ that pinning rewrites.
PINNED_PAGES = (
    "index.html",
    "mathcase/index.html",
    "mathcase/coverage.html",
    "mathcase/coverage-map.json",
    "mathcase/connect/index.html",
)
MANIFEST = "visitor/SERVED-ASSETS.json"
SCHEMA = "mathcase-visitor-served-assets-v1"
BOARD = "visitor/index.html"
ENGINE = "visitor/pyodide-engine.js"
WORKER = "visitor/pyodide-worker.js"
REQUIRED = {BOARD, ENGINE, WORKER, "visitor/workbench.js"}
PLACEHOLDER = b"?v=@STAMP"
STAMP = re.compile(rb'([^"\s]+)\?v=([0-9a-f]{40})-([0-9a-f]{16})')
ENGINE_LITERALS = (
    re.compile(rb'(const SOURCE_REVISION = ")([0-9a-f]{40})(";)'),
    re.compile(rb'(const WORKER_EXPECTED_SHA256 = ")([0-9a-f]{64})(";)'),
)


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def served_files(repo: Path, revision: str) -> dict[str, bytes]:
    """The files the source manifest at this revision lists as served, checked against its hashes."""
    entries = dict(source_entries(repo, revision))
    if MANIFEST not in entries:
        raise SystemExit(f"{MANIFEST} is missing at {revision}")
    try:
        manifest = json.loads(run_git(repo, "cat-file", "blob", entries[MANIFEST]))
        if manifest["schema"] != SCHEMA:
            raise ValueError("unknown schema")
        listed = [(item["path"], item["source_sha256"]) for item in manifest["served"]]
        for path, digest in listed:
            pure = PurePosixPath(path)
            if pure.as_posix() != path or pure.parts[0] != "visitor" or ".." in pure.parts or path == MANIFEST:
                raise ValueError(f"unsafe served path {path!r}")
            if not re.fullmatch(r"[0-9a-f]{64}", digest):
                raise ValueError(f"no source hash for {path}")
        recorded = dict(listed)
        if len(recorded) != len(listed) or not REQUIRED <= set(recorded):
            raise ValueError("served list repeats a file or omits a required one")
    except (ValueError, KeyError, TypeError, IndexError) as error:
        raise SystemExit(f"{MANIFEST} at {revision} is malformed: {error}") from error
    files = {}
    for path, digest in recorded.items():
        if path not in entries:
            raise SystemExit(f"Served file {path} is missing at {revision}")
        data = run_git(repo, "cat-file", "blob", entries[path])
        if sha(data) != digest:
            raise SystemExit(f"{path} at {revision} does not match the hash recorded in {MANIFEST}")
        files[path] = data
    return files


def check_loader_files(repo: Path, revision: str, files: dict[str, bytes]) -> None:
    """Refuse a browser bundle that names a file absent from the revision it will load from."""
    listed = set()
    for name in (ENGINE, WORKER):
        listed.update(re.findall(r'"((?:mathcase|reproduction|config|research)/[^"\r\n]+)"', files[name].decode("utf-8")))
    raw = run_git(repo, "ls-tree", "-r", "--name-only", revision)
    available = set(raw.decode("utf-8").splitlines())
    if not listed or not listed <= available:
        raise SystemExit(f"Browser bundle missing source files at {revision}: " + ", ".join(sorted(listed - available)))


def verify_board(files: dict[str, bytes], pin: str) -> None:
    """The board must be the source files, apart from the three publish-time rewrites."""
    site = ROOT / "mathcase"
    present = {path.relative_to(site).as_posix() for path in (site / "visitor").rglob("*") if path.is_file()}
    if present != set(files):
        raise SystemExit("Board file set differs from the source manifest: " + ", ".join(sorted(present ^ set(files))))
    for name, source in files.items():
        published = (site / name).read_bytes()
        if name == BOARD:
            for reference, revision, tag in STAMP.findall(published):
                asset = site / "visitor" / reference.decode("utf-8")
                if revision.decode() != pin or tag.decode() != sha(asset.read_bytes())[:16]:
                    raise SystemExit(f"{name} has a wrong cache label for {reference.decode()}")
            published = STAMP.sub(lambda match: match[1] + PLACEHOLDER, published)
        elif PLACEHOLDER in published:
            raise SystemExit(f"{name} has a cache label this step does not fill in")
        if name == ENGINE:
            values = (pin, sha((site / WORKER).read_bytes()))
            for pattern, value in zip(ENGINE_LITERALS, values):
                found, original = pattern.search(published), pattern.search(source)
                if not found or not original or found[2].decode() != value:
                    raise SystemExit(f"{name} is not pinned to the published revision and worker")
                published = pattern.sub(lambda match: match[1] + original[2] + match[3], published)
        if published != source:
            raise SystemExit(f"{name} differs from the source file")


def pin_everything(repo: Path, revision: str, old: str) -> None:
    tests = {}
    for name in PIN_TESTS:
        path = ROOT / name
        data = path.read_bytes()
        if data.count(old.encode()) != 1:
            raise SystemExit(f"Expected exactly one existing source pin in {name}")
        tests[path] = data.replace(old.encode(), revision.encode())
    subprocess.run([
        sys.executable, "-B", str(ROOT / "scripts/build_coverage_page.py"),
        "--source-repo", str(repo), "--source-revision", revision,
    ], cwd=ROOT, check=True)
    for path, data in tests.items():
        path.write_bytes(data)


def pin_board_only(pin: str) -> None:
    from build_coverage_page import board_pin_outputs

    for path, content in board_pin_outputs(pin).items():
        path.write_text(content, encoding="utf-8", newline="\n")


def publish(repo: Path, revision: str, copy_only: bool) -> None:
    normalized_origin(repo)
    verify_commit(repo, revision)
    old = json.loads((ROOT / "mathcase/coverage-map.json").read_text(encoding="utf-8"))["source_revision"]
    if not re.fullmatch(r"[0-9a-f]{40}", old):
        raise SystemExit("Invalid existing source pin")
    pin = old if copy_only else revision
    files = served_files(repo, revision)
    check_loader_files(repo, pin, files)

    board = ROOT / "mathcase" / "visitor"
    saved = {ROOT / name: (ROOT / name).read_bytes() for name in (*PINNED_PAGES, *PIN_TESTS)}
    with tempfile.TemporaryDirectory(prefix=".board-sync-", dir=ROOT / "mathcase") as temporary:
        staged, previous = Path(temporary) / "new", Path(temporary) / "previous"
        for name, data in files.items():
            target = staged / PurePosixPath(name).relative_to("visitor")
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
        board.replace(previous)
        try:
            staged.replace(board)
            if copy_only:
                pin_board_only(pin)
            else:
                pin_everything(repo, revision, old)
            verify_board(files, pin)
        except BaseException:
            if board.exists():
                board.replace(Path(temporary) / "rejected")
            previous.replace(board)
            for path, data in saved.items():
                path.write_bytes(data)
            raise


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source-repo", type=Path, required=True)
    parser.add_argument("--source-revision", required=True)
    parser.add_argument("--copy-only", action="store_true", help="update mathcase/visitor/ and keep the committed pin")
    args = parser.parse_args()
    revision = args.source_revision
    if not re.fullmatch(r"[0-9a-f]{40}", revision):
        raise SystemExit("Expected a full public source commit")
    try:
        publish(args.source_repo, revision, args.copy_only)
    except SyncError as error:
        raise SystemExit(f"publish refused: {error}") from error
    print(f"Copied the board from {revision}" + ("" if args.copy_only else f"\nPinned public source {revision}"))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
