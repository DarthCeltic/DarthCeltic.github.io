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


def lists(source: str = '["mathcase/__init__.py"]', data: str = "[]") -> str:
    """The loader lists as the real engine and worker declare them."""
    return (f"const SOURCE_FILES = {source};\n"
            f"const DATA_FILES = {data};\n"
            "const ALL_FILES = [...SOURCE_FILES, ...DATA_FILES];\n")


def board(version: str) -> dict[str, bytes]:
    """Source form of a small board."""
    tags = "".join(f'<script src="{name}?v=@STAMP"></script>\n' for name in LABELLED)
    files = {
        "visitor/index.html": f"<!doctype html>\n<p>{version}</p>\n{tags}",
        "visitor/workbench.css": "body { margin: 0 }\n",
        "visitor/workbench.js": f"const board = '{version}';\n",
        "visitor/fraction-receipt.js": "const receipt = 1;\n",
        "visitor/pipeline.js": "const pipeline = 1;\n",
        "visitor/pyodide-worker.js": lists(),
        "visitor/pyodide-engine.js": (
            f'const SOURCE_REVISION = "{"0" * 40}";\n'
            f'const WORKER_EXPECTED_SHA256 = "{"0" * 64}";\n'
            + lists()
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
    found = {}
    for path in root.rglob("*"):
        name = path.relative_to(root).as_posix()
        if "__pycache__" in path.parts or name.endswith(".git/index"):
            continue
        found[name] = sha(path.read_bytes()) if path.is_file() else "folder"
    return found


class BoardCopyTests(unittest.TestCase):
    def setUp(self) -> None:
        temporary = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(temporary.cleanup)
        # Everything a run could touch sits under one folder, the site's parent included.
        self.outer = Path(temporary.name).resolve() / "outer"
        self.site = self.outer / "site"
        self.source = self.outer / "source"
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
        git(self.site, "init", "-q")
        self.commit_site()

    def commit_site(self) -> None:
        git(self.site, "add", "-A")
        git(self.site, "commit", "-q", "--allow-empty", "-m", "site fixture")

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
               recorded: dict[str, bytes] | None = None, omit_manifest: bool = False,
               repository_only: list[str] | None = None) -> str:
        for name, data in files.items():
            write(self.source, name, data)
        if manifest is None:
            manifest = json.dumps({
                "schema": "mathcase-visitor-served-assets-v1",
                "served": [{"path": name, "source_sha256": sha(data)}
                           for name, data in sorted((recorded or files).items())],
                "repository_only": repository_only or ["visitor/examples/MyCase.lean"],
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
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120,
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

    def assert_refused(self, revision: str, message: str, *extra: str) -> None:
        before = snapshot(self.outer)
        result = self.run_step(revision, *extra)
        self.assertNotEqual(result.returncode, 0, result.stdout)
        self.assertIn(message, result.stderr)
        self.assertEqual(snapshot(self.outer), before)

    def add_to_tree(self, revision: str, extra: dict[str, bytes]) -> str:
        """Add entries with any name to a commit, without putting them on this computer's disk."""
        def run(args: list[str], data: bytes) -> str:
            return subprocess.run(["git", "-C", str(self.source), *args], input=data,
                                  capture_output=True, check=True).stdout.decode().strip()

        root: dict = {}
        raw = subprocess.check_output(["git", "-C", str(self.source), "ls-tree", "-r", "-z", revision])
        entries = [(record.split(b"\t", 1)[1].decode(), record.split()[2].decode()) for record in raw.split(b"\0") if record]
        entries += [(name, run(["hash-object", "-w", "--stdin"], data)) for name, data in extra.items()]
        for name, blob in entries:
            *folders, leaf = name.split("/")
            node = root
            for folder in folders:
                node = node.setdefault(folder, {})
            node[leaf] = blob

        def tree(node: dict) -> str:
            lines = b"".join(
                (f"040000 tree {tree(value)}" if isinstance(value, dict) else f"100644 blob {value}").encode()
                + b"\t" + key.encode() + b"\0" for key, value in node.items())
            return run(["mktree", "-z"], lines)

        result = run(["-c", "user.name=fixture", "-c", "user.email=fixture@invalid",
                      "commit-tree", tree(root), "-p", revision, "-m", "hostile"], b"")
        git(self.source, "update-ref", "refs/remotes/origin/main", result)
        return result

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
        files["visitor/pyodide-worker.js"] = lists(data='["research/absent.json"]').encode()
        self.assert_refused(self.commit(files), "research/absent.json")

    def test_copy_only_updates_the_board_and_keeps_the_committed_pin(self) -> None:
        # The committed pin must be a revision that has the files the loader names.
        pin = self.commit(board("pinned"))
        for name in ("mathcase/coverage-map.json", *PIN_TESTS):
            path = self.site / name
            path.write_bytes(path.read_bytes().replace(OLD_PIN.encode(), pin.encode()))
        self.commit_site()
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


    def hostile(self, name: str, *, in_tree: bool = True) -> str:
        files = board("new")
        data = b"hostile\n"
        revision = self.commit(files, recorded={**files, name: data})
        return self.add_to_tree(revision, {name: data}) if in_tree else revision

    def test_a_served_path_that_is_not_a_plain_relative_name_is_refused(self) -> None:
        sentinel = self.outer / "sentinel.txt"
        sentinel.write_bytes(b"keep me\n")
        inside_drive = (self.outer / "escaped.txt").as_posix().lstrip("/")
        if not inside_drive[1:2] == ":":
            inside_drive = "C:/escaped.txt"
        names = [
            "visitor/..\\..\\..\\..\\escaped.txt", "visitor/..\\..\\..\\..\\sentinel.txt",
            f"visitor/{inside_drive}", "visitor/.hidden.js", "visitor/.well/known.js",
            "visitor/trailing.js.", "visitor/trailing.js ", "visitor/CON", "visitor/CON.js",
            "visitor/NUL", "visitor/nul.txt", "visitor/AUX", "visitor/AUX.css", "visitor/COM1",
            "visitor/COM1.js", "visitor/LPT1", "visitor/LPT1.md", "visitor/workbench.js:stream",
            "visitor/caf\u00e9.js",
        ]
        for name in names:
            with self.subTest(name=name):
                self.assert_refused(self.hostile(name), "unsafe served path")
                self.assert_refused(self.hostile(name), "unsafe served path", "--copy-only")
        with self.subTest(name="empty component"):
            self.assert_refused(self.hostile("visitor//workbench.js", in_tree=False), "unsafe served path")

    def test_a_destination_outside_the_staging_folder_is_refused(self) -> None:
        program = (
            "import sys, pathlib; sys.path.insert(0, sys.argv[1]); import sync_mathcase_site as step\n"
            "step.destination(pathlib.Path(sys.argv[2]), sys.argv[3])\n"
        )
        for name, allowed in (("visitor/a/b.js", True), ("visitor/../../escaped", False), ("visitor/a/../..", False)):
            with self.subTest(name=name):
                result = subprocess.run(
                    [sys.executable, "-B", "-c", program, str(self.site / "scripts"), str(self.outer / "stage"), name],
                    capture_output=True, text=True)
                self.assertEqual(result.returncode == 0, allowed, result.stderr)
                if not allowed:
                    self.assertIn("outside the staging folder", result.stderr)

    def test_a_repository_only_file_listed_as_served_is_refused(self) -> None:
        for marked in ("visitor/pipeline.js", "visitor/Pipeline.js"):
            with self.subTest(marked=marked):
                revision = self.commit(board("new"), repository_only=[marked])
                self.assert_refused(revision, "marked as not served")

    def test_a_manifest_without_a_repository_only_list_is_refused(self) -> None:
        files = board("new")
        manifest = json.dumps({
            "schema": "mathcase-visitor-served-assets-v1",
            "served": [{"path": name, "source_sha256": sha(data)} for name, data in files.items()],
        }).encode()
        self.assert_refused(self.commit(files, manifest=manifest), "malformed")

    def test_a_file_at_the_size_cap_is_published_and_a_larger_one_is_refused(self) -> None:
        files = {**board("new"), "visitor/large.json": b"x" * 1_000_000}
        result = self.run_step(self.commit(files))
        self.assertEqual(result.returncode, 0, result.stderr)
        git(self.site, "checkout", "-q", "--", ".")
        git(self.site, "clean", "-qfd")
        files["visitor/large.json"] += b"x"
        self.assert_refused(self.commit(files), "too large")

    def test_a_board_over_the_total_size_cap_is_refused(self) -> None:
        files = board("new")
        for number in range(3):
            files[f"visitor/part{number}.json"] = str(number).encode() * 700_000
        self.assert_refused(self.commit(files), "too large in total")

    def test_every_loader_entry_must_exist_whatever_its_prefix(self) -> None:
        for name, entry in (("data/absent.json", "data/absent.json"), ("absent.py", "absent.py")):
            with self.subTest(entry=entry):
                files = board("new")
                files["visitor/pyodide-worker.js"] = lists(data=f'["{entry}"]').encode()
                self.assert_refused(self.commit(files), name)

    def test_a_loader_list_that_cannot_be_read_in_full_is_refused(self) -> None:
        variants = {
            "computed entry": lists(source='["mathcase/__init__.py", extra]'),
            "extra source": lists().replace("...DATA_FILES]", '...DATA_FILES, "data/absent.json"]'),
            "list missing": 'const SOURCE_FILES = ["mathcase/__init__.py"];\n',
        }
        for label, text in variants.items():
            with self.subTest(label=label):
                files = board("new")
                files["visitor/pyodide-worker.js"] = text.encode()
                self.assert_refused(self.commit(files), "loader list")

    def test_a_run_after_a_killed_run_refuses_and_changes_nothing(self) -> None:
        revision = self.commit(board("new"))
        for name in ("mathcase/coverage-map.json", *PIN_TESTS):
            path = self.site / name
            path.write_bytes(path.read_bytes().replace(OLD_PIN.encode(), revision.encode()))
        self.commit_site()
        script = self.site / "scripts/build_coverage_page.py"
        real = script.read_bytes()
        script.write_bytes(b"import os\ndef board_pin_outputs(pin):\n    os._exit(9)\n")
        self.assertEqual(self.run_step(revision, "--copy-only").returncode, 9)
        script.write_bytes(real)
        self.assert_refused(revision, ".board-sync-", "--copy-only")

    def test_an_uncommitted_change_to_a_file_the_step_replaces_is_refused(self) -> None:
        revision = self.commit(board("new"))
        for name in ("mathcase/visitor/workbench.js", "mathcase/visitor/untracked.js", "mathcase/coverage.html"):
            with self.subTest(name=name):
                path = self.site / name
                before = path.read_bytes() if path.exists() else None
                path.write_bytes((before or b"") + b"\n")
                self.assert_refused(revision, "uncommitted")
                path.unlink() if before is None else path.write_bytes(before)


if __name__ == "__main__":
    unittest.main()
