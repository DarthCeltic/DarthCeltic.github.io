"""Publish one verified public MathCase main commit: copy its served board files, then pin them.

The served files are the ones visitor/SERVED-ASSETS.json lists at that commit. They are
read from Git objects at the commit, never from a working tree, and replace
mathcase/visitor/. The only rewrites on top are the board page's cache labels, the
engine's source revision and the engine's expected worker hash. If the step raises an
error or is interrupted, it puts back every file it changes. A killed process or a power
loss cannot do that; the next run finds what was left and refuses to start.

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

from sync_mathcase_visitor import (
    MAX_TOTAL_BYTES, SyncError, normalized_origin, run_git, source_entries, verify_commit,
)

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
# The largest served file was 160,684 bytes and all 33 came to 479,486 when this was set.
# The total cap is the one the visitor copy script already used.
MAX_FILE_BYTES = 1_000_000
# Served paths are plain ASCII names that mean the same file on every system.
SAFE_PATH = re.compile(r"visitor(?:/[A-Za-z0-9_][A-Za-z0-9._-]*)+")
DEVICE_NAMES = {"CON", "PRN", "AUX", "NUL", *(f"{kind}{n}" for kind in ("COM", "LPT") for n in range(10))}
STAGING = ".board-sync-"
PLACEHOLDER = b"?v=@STAMP"
STAMP = re.compile(rb'([^"\s]+)\?v=([0-9a-f]{40})-([0-9a-f]{16})')
ENGINE_LITERALS = (
    re.compile(rb'(const SOURCE_REVISION = ")([0-9a-f]{40})(";)'),
    re.compile(rb'(const WORKER_EXPECTED_SHA256 = ")([0-9a-f]{64})(";)'),
)


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def safe_served_path(path: str) -> bool:
    return bool(SAFE_PATH.fullmatch(path)) and not any(
        part.endswith(".") or part.split(".")[0].upper() in DEVICE_NAMES for part in path.split("/"))


def destination(staged: Path, name: str) -> Path:
    """Where a served file goes in the staging folder, which it must not leave."""
    root = staged.resolve()
    target = root.joinpath(*PurePosixPath(name).parts[1:]).resolve()
    if target == root or not target.is_relative_to(root):
        raise SystemExit(f"{name!r} would be written outside the staging folder")
    return target


def blob(repo: Path, object_id: str, path: str) -> bytes:
    """Read a file only after checking its size."""
    size = int(run_git(repo, "cat-file", "-s", object_id))
    if size > MAX_FILE_BYTES:
        raise SystemExit(f"{path} is too large: {size} bytes, limit {MAX_FILE_BYTES}")
    return run_git(repo, "cat-file", "blob", object_id)


def served_files(repo: Path, revision: str) -> dict[str, bytes]:
    """The files the source manifest at this revision lists as served, checked against its hashes."""
    entries = dict(source_entries(repo, revision))
    if MANIFEST not in entries:
        raise SystemExit(f"{MANIFEST} is missing at {revision}")
    try:
        manifest = json.loads(blob(repo, entries[MANIFEST], MANIFEST))
        if manifest["schema"] != SCHEMA:
            raise ValueError("unknown schema")
        listed = [(item["path"], item["source_sha256"]) for item in manifest["served"]]
        for path, digest in listed:
            if not safe_served_path(path) or path == MANIFEST:
                raise ValueError(f"unsafe served path {path!r}")
            if not re.fullmatch(r"[0-9a-f]{64}", digest):
                raise ValueError(f"no source hash for {path}")
        recorded = dict(listed)
        if len({path.casefold() for path in recorded}) != len(listed) or not REQUIRED <= set(recorded):
            raise ValueError("served list repeats a file or omits a required one")
        marked = list(manifest["repository_only"])
        for key in ("repository_assets", "site_owned_outside_visitor"):
            marked += [item["path"] for item in manifest.get(key, [])]
        both = {path.casefold() for path in marked} & {path.casefold() for path in recorded}
        if both:
            raise ValueError("listed as served but marked as not served: " + ", ".join(sorted(both)))
    except (ValueError, KeyError, TypeError, AttributeError) as error:
        raise SystemExit(f"{MANIFEST} at {revision} is malformed: {error}") from error
    total = 0
    for path in recorded:
        if path not in entries:
            raise SystemExit(f"Served file {path} is missing at {revision}")
        total += int(run_git(repo, "cat-file", "-s", entries[path]))
    if total > MAX_TOTAL_BYTES:
        raise SystemExit(f"The served board is too large in total: {total} bytes, limit {MAX_TOTAL_BYTES}")
    files = {}
    for path, digest in recorded.items():
        data = blob(repo, entries[path], path)
        if sha(data) != digest:
            raise SystemExit(f"{path} at {revision} does not match the hash recorded in {MANIFEST}")
        files[path] = data
    return files


def loader_entries(name: str, text: str) -> list[str]:
    """Every path the engine or worker loads. Anything that cannot be read in full is refused."""
    entries = []
    for label in ("SOURCE_FILES", "DATA_FILES"):
        bodies = re.findall(rf"const {label} = \[(.*?)\];", text, re.DOTALL)
        literal = r'"([^"\\\r\n]*)"'
        if len(bodies) != 1 or not re.fullmatch(r"[\s,]*", re.sub(literal, "", bodies[0])):
            raise SystemExit(f"Cannot read the loader list {label} in {name}")
        entries += re.findall(literal, bodies[0])
    if "const ALL_FILES = [...SOURCE_FILES, ...DATA_FILES];" not in text:
        raise SystemExit(f"Cannot read the loader list in {name}: ALL_FILES is not the two lists")
    return entries


def check_loader_files(repo: Path, revision: str, files: dict[str, bytes]) -> None:
    """Refuse a browser bundle that names a file absent from the revision it will load from."""
    listed = set()
    for name in (ENGINE, WORKER):
        listed.update(loader_entries(name, files[name].decode("utf-8")))
    raw = run_git(repo, "ls-tree", "-r", "-z", "--name-only", revision)
    available = set(raw.decode("utf-8").split("\0"))
    if not listed or "" in listed or not listed <= available:
        raise SystemExit(f"Browser bundle missing source files at {revision}: " + ", ".join(sorted(listed - available)))


def refuse_unfinished_or_edited_tree() -> None:
    """Start only from a clean tree, so that nothing half done or hand edited is overwritten.

    It refuses and does not restore: restoring could discard someone's edits, and the
    publish workflow always starts from a fresh checkout.
    """
    left = sorted((ROOT / "mathcase").glob(STAGING + "*"))
    if left:
        raise SystemExit(
            f"mathcase/{left[0].name} is left from an unfinished run. Restore mathcase/visitor/ and the "
            "pinned pages from Git, delete that folder, and run again.")
    result = subprocess.run(
        ["git", "--no-optional-locks", "-C", str(ROOT), "status", "--porcelain", "--untracked-files=all",
         "--", "mathcase/visitor", *PINNED_PAGES, *PIN_TESTS],
        capture_output=True, text=True, encoding="utf-8",
    )
    if result.returncode:
        raise SystemExit("Cannot check for uncommitted changes: " + result.stderr.strip())
    changed = [line for line in result.stdout.splitlines() if "__pycache__" not in line]
    if changed:
        raise SystemExit("Refusing to overwrite uncommitted changes:\n" + "\n".join(changed))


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
    refuse_unfinished_or_edited_tree()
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
    with tempfile.TemporaryDirectory(prefix=STAGING, dir=ROOT / "mathcase") as temporary:
        staged, previous = Path(temporary) / "new", Path(temporary) / "previous"
        for name, data in files.items():
            target = destination(staged, name)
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
