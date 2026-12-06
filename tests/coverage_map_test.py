import json
import subprocess
import sys
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
MAP = ROOT / "mathcase" / "coverage-map.json"
PAGE = ROOT / "mathcase" / "coverage.html"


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
        self.assertEqual(payload["source_revision"], "dd1bd56ff0363ee9dc3cddb4d837e628e22ea102")
        self.assertEqual(len(payload["data"]["entries"]), 12)
        self.assertIn("guided proof and revision", {row["kind"] for row in payload["data"]["entries"]})
        geometry = {row["kind"]: row for row in payload["data"]["entries"] if row["kind"] in {"circle area", "triangle midpoint"}}
        self.assertEqual(geometry["circle area"]["state"], "answers")
        self.assertEqual(len(geometry["circle area"]["examples"]), 5)
        self.assertEqual(geometry["triangle midpoint"]["state"], "recognised_not_yet_checkable")
        self.assertEqual({row["kind"] for row in payload["data"]["entries"]} & {"geometry basics", "ratios and rates"}, {"geometry basics", "ratios and rates"})


if __name__ == "__main__":
    unittest.main()
