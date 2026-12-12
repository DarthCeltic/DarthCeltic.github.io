import json
import copy
import html
import importlib.util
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
EXPECTED_SOURCE_REVISION = "6a25a3cf68d01e92833aa21d37d1ffb68032f519"


class CoverageMapTests(unittest.TestCase):
    def test_page_is_generated_from_pinned_engine_output(self):
        result = subprocess.run(
            [sys.executable, "scripts/build_coverage_page.py", "--check"],
            cwd=ROOT,
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=False,
        )
        self.assertEqual(result.returncode, 0, result.stderr or result.stdout)

    def test_map_has_the_engine_rows_and_pin(self):
        payload = json.loads(MAP.read_text(encoding="utf-8"))
        self.assertEqual(payload["data"]["schema"], "mathcase-coverage-map-v1")
        self.assertEqual(payload["source_revision"], EXPECTED_SOURCE_REVISION)
        self.assertEqual(len(payload["data"]["entries"]), 60)
        motion = next(row for row in payload["data"]["entries"] if row["kind"] == "two-traveler motion")
        self.assertEqual(motion["state"], "answers")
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

    def test_home_coverage_pitch_is_generated_for_every_map_entry(self):
        module_path = ROOT / "scripts" / "build_coverage_page.py"
        spec = importlib.util.spec_from_file_location("build_coverage_page", module_path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        payload = json.loads(MAP.read_text(encoding="utf-8"))
        page = (ROOT / "mathcase" / "index.html").read_text(encoding="utf-8")
        generated = module.render_home(page, payload)
        self.assertEqual(page, generated)
        start = page.index(module.ROOT_COVERAGE_START)
        end = page.index(module.ROOT_COVERAGE_END, start)
        block = page[start:end]
        for entry in payload["data"]["entries"]:
            marker = f"<strong>{html.escape(entry['kind'])}</strong>"
            if entry["state"] == "answers" or entry["state"] not in {"checked_structured_not_plain", "answers"}:
                self.assertEqual(block.count(marker), 1)
            else:
                self.assertNotIn(marker, block)
        mutated = copy.deepcopy(payload)
        mutated["data"]["entries"][0]["state"] = "not_yet"
        self.assertNotEqual(module.render_home(page, mutated), generated)

    def test_home_pitch_summarises_structured_rows_and_names_declines(self):
        module_path = ROOT / "scripts" / "build_coverage_page.py"
        spec = importlib.util.spec_from_file_location("build_coverage_page", module_path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        payload = json.loads(MAP.read_text(encoding="utf-8"))
        block = module.render_home((ROOT / "mathcase" / "index.html").read_text(encoding="utf-8"), payload)
        structured = sum(row["state"] == "checked_structured_not_plain" for row in payload["data"]["entries"])
        self.assertIn("<h3>Can do</h3>", block)
        self.assertIn("<h3>Declines or needs more input</h3>", block)
        self.assertIn(f"<strong>{structured} kinds</strong> are available through a set form or connector", block)
        self.assertIn('href="coverage.html">See the full coverage map</a>', block)
        self.assertIn("open claims decline or point to scoped evidence up to N", block)
        self.assertNotIn("<strong>formal rational expressions</strong>", block)

    def test_task_cards_preserve_every_kind_method_limit_and_example(self):
        spec = importlib.util.spec_from_file_location("build_coverage_page", ROOT / "scripts" / "build_coverage_page.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        payload = json.loads(MAP.read_text(encoding="utf-8"))
        page = PAGE.read_text(encoding="utf-8")
        self.assertEqual(page.count("data-coverage-card "), len(payload["data"]["entries"]))
        self.assertEqual(page.count("data-coverage-group>"), len(module.TASK_GROUPS))
        self.assertNotIn("<table>", page)
        for entry in payload["data"]["entries"]:
            self.assertIn(f"<h3>{html.escape(entry['kind'])}</h3>", page)
            self.assertIn(html.escape(module._method_text(entry)), page)
            self.assertIn(html.escape(module._boundary_text(entry)), page)
            for example in entry["examples"]:
                self.assertIn(html.escape(module._visitor_text(example)), page)
        self.assertIn('src="coverage.js"', page)
        self.assertIn('href="https://math.mit.edu/~drew/grh/"', page)
        self.assertIn("does not compile or elaborate the Riemann proof", page)
        self.assertIn("Bach’s published bound", page)
        self.assertIn("a published finite primality bound for some larger values", page)
        self.assertIn("The receipt names the evidence used for that input", page)
        self.assertIn("checks source identity only", page)
        self.assertNotIn("certified upstream (riemann-source-audit-v1)", page)


if __name__ == "__main__":
    unittest.main()
