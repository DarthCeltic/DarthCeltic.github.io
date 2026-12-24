"""The publish step must take the served board files from the revision it pins."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
OLD_PIN = "a" * 40
SCRIPTS = ("sync_mathcase_site.py", "sync_mathcase_visitor.py", "build_coverage_page.py", "build_structured_door.py")
PAGES = ("index.html", "mathcase/index.html", "mathcase/coverage.html", "mathcase/connect/index.html")
PIN_TESTS = (
    "tests/board_question_entry_browser.py",
    "tests/board_sidebar_browser.py",
    "tests/consecutive_questions_browser.py",
    "tests/coverage_map_test.py",
    "tests/visitor_native_recovery_browser.py",
)
# The board page names seven stamped assets, as the real one does.
LABELLED = (
    "workbench.css", "../board-view.css", "../board-view.js", "fraction-receipt.js",
    "pyodide-engine.js", "pipeline.js", "workbench.js",
)


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def board(version: str) -> dict[str, bytes]:
    """Source form of a small board."""
    tags = "".join(f'<script src="{name}?v=@STAMP"></script>\n' for name in LABELLED)
    files = {
        "visitor/index.html": f"<!doctype html>\n<p>{version}</p>\n{tags}",
        "visitor/workbench.css": "body { margin: 0 }\n",
        "visitor/workbench.js": f"const board = '{version}';\n",
        "visitor/fraction-receipt.js": "const receipt = 1;\n",
        "visitor/pipeline.js": "const pipeline = 1;\n",
        "visitor/pyodide-worker.js": 'const SOURCE_FILES = ["mathcase/__init__.py"];\n',
        "visitor/pyodide-engine.js": (
            f'const SOURCE_REVISION = "{"0" * 40}";\n'
            f'const WORKER_EXPECTED_SHA256 = "{"0" * 64}";\n'
            'const SOURCE_FILES = ["mathcase/__init__.py"];\n'
        ),
    }
    return {name: text.encode() for name, text in files.items()}


def write(root: Path, name: str, data: bytes) -> None:
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def git(repo: Path, *args: str) -> str:
    return subprocess.check_output(
        ["git", "-C", str(repo), "-c", "user.name=fixture", "-c", "user.email=fixture@invalid",
         "-c", "core.autocrlf=false", *args], text=True,
    ).strip()


def snapshot(root: Path) -> dict[str, str]:
    return {
        path.relative_to(root).as_posix(): sha(path.read_bytes())
        for path in root.rglob("*") if path.is_file() and "__pycache__" not in path.parts
    }


class BoardCopyTests(unittest.TestCase):
    def setUp(self) -> None:
        temporary = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(temporary.cleanup)
        self.site = Path(temporary.name) / "site"
        self.source = Path(temporary.name) / "source"
        self.make_site()
        self.make_source()

    def make_site(self) -> None:
        for name in SCRIPTS:
            write(self.site, f"scripts/{name}", (ROOT / "scripts" / name).read_bytes())
        for name in PAGES:
            write(self.site, name, (ROOT / name).read_bytes())
        for name in PIN_TESTS:
            write(self.site, name, f"PIN = '{OLD_PIN}'\n".encode())
        self.map = json.loads((ROOT / "mathcase/coverage-map.json").read_text(encoding="utf-8"))
        self.map["source_revision"] = OLD_PIN
        write(self.site, "mathcase/coverage-map.json", json.dumps(self.map).encode())
        write(self.site, "mathcase/board-view.js", b"const view = 1;\n")
        write(self.site, "mathcase/board-view.css", b"p { color: black }\n")
        stale = board("stale")
        for name, data in stale.items():
            data = data.replace(b"?v=@STAMP", f"?v={OLD_PIN}-{'b' * 16}".encode())
            write(self.site, f"mathcase/{name}", data)
        write(self.site, "mathcase/visitor/retired.js", b"const retired = 1;\n")

    def make_source(self) -> None:
        self.source.mkdir(parents=True)
        git(self.source, "init", "-q")
        git(self.source, "remote", "add", "origin", "https://github.com/DarthCeltic/MathCase.git")
        write(self.source, "mathcase/__init__.py", b"")
        write(self.source, "mathcase/connect/__init__.py", b"")
        write(self.source, "mathcase/connect/map.json", json.dumps({"data": self.map["data"]}).encode())
        write(self.source, "mathcase/connect/coverage.py", (
            b"import json, pathlib\n"
            b"def get_map():\n"
            b"    return json.loads(pathlib.Path(__file__).with_name('map.json').read_text(encoding='utf-8'))\n"
        ))
        write(self.source, "deploy/mcp-bundle/manifest.json", b'{"version": "1.2.3"}\n')
        write(self.source, "visitor/examples/MyCase.lean", b"-- repository only\n")

    def commit(self, files: dict[str, bytes], *, manifest: bytes | None = None,
               recorded: dict[str, bytes] | None = None, omit_manifest: bool = False) -> str:
        for name, data in files.items():
            write(self.source, name, data)
        if manifest is None:
            manifest = json.dumps({
                "schema": "mathcase-visitor-served-assets-v1",
                "served": [{"path": name, "source_sha256": sha(data)}
                           for name, data in sorted((recorded or files).items())],
                "repository_only": ["visitor/examples/MyCase.lean"],
            }).encode()
        path = self.source / "visitor/SERVED-ASSETS.json"
        if omit_manifest:
            path.unlink(missing_ok=True)
        else:
            path.write_bytes(manifest)
        git(self.source, "add", "-A")
        git(self.source, "commit", "-q", "--allow-empty", "-m", "fixture")
        revision = git(self.source, "rev-parse", "HEAD")
        git(self.source, "update-ref", "refs/remotes/origin/main", revision)
        return revision

    def run_step(self, revision: str, *extra: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, "-B", str(self.site / "scripts/sync_mathcase_site.py"),
             "--source-repo", str(self.source), "--source-revision", revision, *extra],
            capture_output=True, text=True, encoding="utf-8", errors="replace",
        )

    def published(self, name: str) -> bytes:
        return (self.site / "mathcase" / name).read_bytes()

    def assert_labels(self, pin: str) -> None:
        found = re.findall(rb'([^"\s]+)\?v=([0-9a-f]{40})-([0-9a-f]{16})"', self.published("visitor/index.html"))
        self.assertEqual(len(found), 7)
        for reference, revision, tag in found:
            self.assertEqual(revision.decode(), pin)
            asset = self.published("visitor/" + reference.decode())
            self.assertEqual(tag.decode(), sha(asset)[:16], reference)

    def assert_refused(self, revision: str, message: str) -> None:
        before = snapshot(self.site)
        result = self.run_step(revision)
        self.assertNotEqual(result.returncode, 0, result.stdout)
        self.assertIn(message, result.stderr)
        self.assertEqual(snapshot(self.site), before)

    def test_published_workbench_is_the_pinned_revisions_blob(self) -> None:
        files = board("new")
        revision = self.commit(files)
        # A later revision and the working tree must not leak into the published files.
        self.commit(board("later"))
        write(self.source, "visitor/workbench.js", b"const board = 'uncommitted';\n")
        result = self.run_step(revision)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.published("visitor/workbench.js"), files["visitor/workbench.js"])

    def test_served_files_are_copied_and_repository_only_files_are_not(self) -> None:
        files = board("new")
        result = self.run_step(self.commit(files))
        self.assertEqual(result.returncode, 0, result.stderr)
        for name in set(files) - {"visitor/index.html", "visitor/pyodide-engine.js"}:
            self.assertEqual(self.published(name), files[name], name)
        self.assertFalse((self.site / "mathcase/visitor/examples").exists())
        self.assertFalse((self.site / "mathcase/visitor/SERVED-ASSETS.json").exists())

    def test_a_file_dropped_from_the_manifest_is_removed(self) -> None:
        result = self.run_step(self.commit(board("new")))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse((self.site / "mathcase/visitor/retired.js").exists())
        self.assertEqual(
            {f"visitor/{path.name}" for path in (self.site / "mathcase/visitor").iterdir()}, set(board("new")))

    def test_pin_worker_hash_and_seven_labels_hold_after_the_copy(self) -> None:
        files = board("new")
        revision = self.commit(files)
        result = self.run_step(revision)
        self.assertEqual(result.returncode, 0, result.stderr)
        engine = self.published("visitor/pyodide-engine.js").decode()
        self.assertIn(f'SOURCE_REVISION = "{revision}"', engine)
        self.assertIn(f'WORKER_EXPECTED_SHA256 = "{sha(files["visitor/pyodide-worker.js"])}"', engine)
        self.assert_labels(revision)
        self.assertIn(b"<p>new</p>", self.published("visitor/index.html"))

    def test_a_label_count_other_than_seven_leaves_the_tree_untouched(self) -> None:
        files = board("new")
        files["visitor/index.html"] = files["visitor/index.html"].replace(b"pipeline.js?v=@STAMP", b"pipeline.js")
        self.assert_refused(self.commit(files), "seven")

    def test_an_unstamped_reference_outside_the_board_page_is_refused(self) -> None:
        files = board("new")
        files["visitor/pipeline.js"] = b"load('workbench.js?v=@STAMP');\n"
        self.assert_refused(self.commit(files), "visitor/pipeline.js")

    def test_a_hash_mismatch_leaves_the_tree_untouched(self) -> None:
        files = board("new")
        recorded = {**files, "visitor/workbench.js": b"something else\n"}
        self.assert_refused(self.commit(files, recorded=recorded), "does not match")

    def test_a_missing_manifest_fails(self) -> None:
        self.assert_refused(self.commit(board("new"), omit_manifest=True), "SERVED-ASSETS.json")

    def test_a_malformed_manifest_fails(self) -> None:
        self.assert_refused(self.commit(board("new"), manifest=b'{"served": "all"}'), "SERVED-ASSETS.json")

    def test_a_listed_file_missing_at_the_revision_fails(self) -> None:
        files = board("new")
        recorded = {**files, "visitor/absent.js": b"absent\n"}
        self.assert_refused(self.commit(files, recorded=recorded), "visitor/absent.js")

    def test_a_loader_file_missing_at_the_revision_fails(self) -> None:
        files = board("new")
        files["visitor/pyodide-worker.js"] = b'const DATA_FILES = ["research/absent.json"];\n'
        self.assert_refused(self.commit(files), "research/absent.json")

    def test_copy_only_updates_the_board_and_keeps_the_committed_pin(self) -> None:
        # The committed pin must be a revision that has the files the loader names.
        pin = self.commit(board("pinned"))
        for name in ("mathcase/coverage-map.json", *PIN_TESTS):
            path = self.site / name
            path.write_bytes(path.read_bytes().replace(OLD_PIN.encode(), pin.encode()))
        files = board("new")
        revision = self.commit(files)
        before = snapshot(self.site)
        result = self.run_step(revision, "--copy-only")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.published("visitor/workbench.js"), files["visitor/workbench.js"])
        self.assertIn(f'SOURCE_REVISION = "{pin}"', self.published("visitor/pyodide-engine.js").decode())
        self.assert_labels(pin)
        changed = {name for name, digest in snapshot(self.site).items() if before.get(name) != digest}
        self.assertTrue(all(name.startswith("mathcase/visitor/") for name in changed), changed)


if __name__ == "__main__":
    unittest.main()
