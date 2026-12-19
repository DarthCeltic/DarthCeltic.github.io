"""Refresh the public board from one verified public MathCase main commit."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
PIN_TESTS = (
    "tests/board_question_entry_browser.py",
    "tests/board_sidebar_browser.py",
    "tests/consecutive_questions_browser.py",
    "tests/coverage_map_test.py",
    "tests/visitor_native_recovery_browser.py",
)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-repo", type=Path, required=True)
    parser.add_argument("--source-revision", required=True)
    args = parser.parse_args()
    revision = args.source_revision
    if not re.fullmatch(r"[0-9a-f]{40}", revision):
        raise SystemExit("Expected a full public source commit")
    old = json.loads((ROOT / "mathcase/coverage-map.json").read_text(encoding="utf-8"))["source_revision"]
    if not re.fullmatch(r"[0-9a-f]{40}", old):
        raise SystemExit("Invalid existing source pin")
    tests = {}
    for name in PIN_TESTS:
        path = ROOT / name
        data = path.read_bytes()
        if data.count(old.encode()) != 1:
            raise SystemExit(f"Expected exactly one existing source pin in {name}")
        tests[path] = data.replace(old.encode(), revision.encode())

    # Refuse a browser bundle that references a file absent from this revision.
    worker = (ROOT / "mathcase/visitor/pyodide-worker.js").read_text(encoding="utf-8")
    listed = set(re.findall(r'"((?:mathcase|reproduction|config)/[^"\r\n]+)"', worker))
    raw = subprocess.check_output(["git", "-C", str(args.source_repo), "ls-tree", "-r", "--name-only", revision])
    available = set(raw.decode("utf-8").splitlines())
    if not listed or not listed <= available:
        raise SystemExit("Browser bundle missing source files: " + ", ".join(sorted(listed - available)))
    subprocess.run([
        sys.executable, "-B", str(ROOT / "scripts/build_coverage_page.py"),
        "--source-repo", str(args.source_repo), "--source-revision", revision,
    ], cwd=ROOT, check=True)
    for path, data in tests.items():
        path.write_bytes(data)
    print(f"Pinned public source {revision}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
