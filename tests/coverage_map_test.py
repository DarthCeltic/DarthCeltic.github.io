import json
import re
import subprocess
import sys
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
MAP = ROOT / "mathcase" / "coverage-map.json"
PAGE = ROOT / "mathcase" / "coverage.html"
CONNECT = ROOT / "mathcase" / "connect" / "index.html"
ENGINE = ROOT / "mathcase" / "visitor" / "pyodide-engine.js"
BOARD = ROOT / "mathcase" / "visitor" / "index.html"
EXPECTED_SOURCE_REVISION = "8bc67c5a00c5a4e7be611ee436e99392f12362f9"


class CoverageMapTests(unittest.TestCase):
    def test_page_is_generated_from_pinned_engine_output(self):
        result = subprocess.run(
            [sys.executable, "scripts/build_coverage_page.py", "--check"],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(result.returncode, 0, result.stderr or result.stdout)

    def test_map_has_the_engine_rows_and_pin(self):
        payload = json.loads(MAP.read_text(encoding="utf-8"))
        self.assertEqual(payload["data"]["schema"], "mathcase-coverage-map-v1")
        self.assertEqual(payload["source_revision"], EXPECTED_SOURCE_REVISION)
        self.assertEqual(len(payload["data"]["entries"]), 51)
        self.assertIn("guided proof and revision", {row["kind"] for row in payload["data"]["entries"]})
        self.assertEqual(
            next(row for row in payload["data"]["entries"] if row["kind"] == "exact complex arithmetic")["state"],
            "checked_structured_not_plain",
        )
        geometry = {row["kind"]: row for row in payload["data"]["entries"] if row["kind"] in {"circle area", "triangle midpoint"}}
        self.assertEqual(geometry["circle area"]["state"], "answers")
        self.assertEqual(len(geometry["circle area"]["examples"]), 5)
        self.assertEqual(geometry["triangle midpoint"]["state"], "recognised_not_yet_checkable")
        self.assertEqual({row["kind"] for row in payload["data"]["entries"]} & {"geometry basics", "ratios and rates"}, {"geometry basics", "ratios and rates"})

    def test_board_engine_and_cache_pins_match_the_coverage_map(self):
        payload = json.loads(MAP.read_text(encoding="utf-8"))
        revision = payload["source_revision"]
        engine = ENGINE.read_text(encoding="utf-8")
        board = BOARD.read_text(encoding="utf-8")
        self.assertEqual(re.search(r'const SOURCE_REVISION = "([0-9a-f]{40})"', engine).group(1), revision)
        self.assertEqual(revision, EXPECTED_SOURCE_REVISION)
        self.assertIn(f"/commit/{revision}", CONNECT.read_text(encoding="utf-8"))
        self.assertIn(f"<code>{revision}</code>", PAGE.read_text(encoding="utf-8"))
        cache_versions = re.findall(r'\?v=([0-9a-f]{40})-[0-9a-f]+', board)
        self.assertEqual(len(cache_versions), 7)
        self.assertEqual(set(cache_versions), {revision})

    def test_map_keeps_current_source_examples(self):
        payload = json.loads(MAP.read_text(encoding="utf-8"))
        rows = {row["kind"]: row for row in payload["data"]["entries"]}
        complex_example = next(
            example for example in rows["exact complex arithmetic"]["examples"]
            if "complex_divide" in example
        )
        self.assertIn('"real":"1/10"', complex_example)
        self.assertIn('"imag":"7/10"', complex_example)
        unit_example = next(
            example for example in rows["exact unit conversion"]["examples"]
            if '"value":5' in example and '"from":"feet"' in example
        )
        self.assertIn("381/250", unit_example)

    def test_coverage_and_connect_do_not_repeat_removed_set_form_sentence(self):
        removed = "Your AI sends these to MathCase in a set form."
        self.assertNotIn(removed, PAGE.read_text(encoding="utf-8"))
        self.assertNotIn(removed, CONNECT.read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
