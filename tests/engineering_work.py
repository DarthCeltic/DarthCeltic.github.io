from __future__ import annotations

import json
import subprocess
import sys
import unittest
from pathlib import Path

from pypdf import PdfReader


ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / "engineering-work" / "build.py"
PDF = ROOT / "Ryan-Gurganious-Engineering-Work.pdf"
FACTS = json.loads((ROOT / "engineering-work" / "facts.json").read_text(encoding="utf-8"))


class EngineeringWorkSampleTests(unittest.TestCase):
    def test_source_build_is_current_one_page_and_link_complete(self):
        result = subprocess.run(
            [sys.executable, "-B", str(BUILD), "--check"],
            cwd=ROOT,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="strict",
            check=False,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("ENGINEERING_WORK_CHECK_OK", result.stdout)

        reader = PdfReader(str(PDF))
        self.assertEqual(len(reader.pages), 1)
        text = reader.pages[0].extract_text() or ""
        normalized = " ".join(text.split())
        for phrase in (
            "R Y A N   J .   G U R G A N I O U S",
            "AI builder",
            "MathCase",
            "verified math answers, worked the way a mathematician would",
            "How I built it.",
            "One catch.",
            f"Release {FACTS['version']}",
            f"{FACTS['kinds']} kinds of math",
            f"{FACTS['tests']} automated tests",
            "How I work",
            "darthceltic.github.io",
            "github.com/DarthCeltic",
            "linkedin.com/in/ryan-gurganious",
        ):
            self.assertIn(" ".join(phrase.split()), normalized)
        self.assertNotIn("merged PRs", normalized)
        self.assertNotRegex(text, r"[ï¿½â][^\n]*")

        expected = {
            "https://darthceltic.github.io/mathcase/",
            "https://github.com/DarthCeltic/MathCase/releases",
            "https://darthceltic.github.io/mathcase/results-index.html",
            "https://github.com/DarthCeltic/MathCase",
            "https://youtu.be/eI_AE5k_yv8",
            "https://github.com/DarthCeltic/Determinex/blob/18e9e5196feeb97a11866dc61ba118bb9fab3c49/verify.py",
            "https://github.com/ScrollPrize/villa/pull/1440",
            "https://blog.aifoundry.org/p/the-people-the-drama-the-kernels",
            "https://github.com/aifoundry-org/hf-hackathon/pull/61",
            "https://darthceltic.github.io/",
            "https://github.com/DarthCeltic",
            "https://www.linkedin.com/in/ryan-gurganious/",
            "mailto:darthceltic1985@gmail.com",
        }
        found = set()
        for page in reader.pages:
            for annotation in page.get("/Annots", []):
                action = annotation.get_object().get("/A")
                if action and action.get("/URI"):
                    found.add(str(action["/URI"]))
        self.assertEqual(found, expected)


if __name__ == "__main__":
    unittest.main()
