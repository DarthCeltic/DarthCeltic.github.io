from __future__ import annotations

import json
import shutil
import subprocess
import sys
import tempfile
import unittest
import zlib
from pathlib import Path

from pypdf import PdfReader
from pypdf import PdfWriter
from pypdf.generic import ContentStream, DecodedStreamObject, NameObject, NumberObject
from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / "engineering-work" / "build.py"
PDF = ROOT / "Ryan-Gurganious-Engineering-Work.pdf"
FACTS = json.loads((ROOT / "engineering-work" / "facts.json").read_text(encoding="utf-8"))


class EngineeringWorkSampleTests(unittest.TestCase):
    @staticmethod
    def _write_red_photo_copy(destination: Path) -> None:
        reader = PdfReader(str(PDF))
        page = reader.pages[0]
        for reference in (page["/Resources"].get("/XObject") or {}).values():
            image = reference.get_object()
            if image.get("/Subtype") == "/Image" and int(image.get("/Width", 0)) == 480:
                pixels = Image.new("RGB", (480, 480), (185, 24, 24)).tobytes()
                image._data = zlib.compress(pixels)
                image[NameObject("/Filter")] = NameObject("/FlateDecode")
                image[NameObject("/ColorSpace")] = NameObject("/DeviceRGB")
                image[NameObject("/BitsPerComponent")] = NumberObject(8)
        writer = PdfWriter()
        writer.clone_document_from_reader(reader)
        with destination.open("wb") as stream:
            writer.write(stream)

    @staticmethod
    def _write_moved_photo_copy(destination: Path) -> None:
        reader = PdfReader(str(PDF))
        contents = reader.pages[0].get_contents()
        original = b"92 0 0 92 472 654 cm"
        changed = b"92 0 0 92 492 654 cm"
        data = contents.get_data()
        if original not in data:
            raise AssertionError("portrait placement marker was not found")
        replacement = DecodedStreamObject()
        replacement.set_data(data.replace(original, changed, 1))
        reader.pages[0][NameObject("/Contents")] = replacement
        writer = PdfWriter()
        writer.add_page(reader.pages[0])
        with destination.open("wb") as stream:
            writer.write(stream)

    @staticmethod
    def _write_font_size_copy(destination: Path) -> None:
        reader = PdfReader(str(PDF))
        page = reader.pages[0]
        data = page.get_contents().get_data()
        if data.count(b"9.5 Tf") != 1:
            raise AssertionError("name-line font-size marker was not found exactly once")
        replacement = DecodedStreamObject()
        replacement.set_data(data.replace(b"9.5 Tf", b"13 Tf", 1))
        page[NameObject("/Contents")] = replacement
        writer = PdfWriter()
        writer.add_page(page)
        with destination.open("wb") as stream:
            writer.write(stream)

    @staticmethod
    def _write_red_navy_copy(destination: Path) -> None:
        reader = PdfReader(str(PDF))
        page = reader.pages[0]
        data = page.get_contents().get_data()
        marker = b".05098 .101961 .188235 rg"
        if data.count(marker) < 1:
            raise AssertionError("navy fill marker was not found")
        replacement = DecodedStreamObject()
        replacement.set_data(data.replace(marker, b"1 0 0 rg"))
        page[NameObject("/Contents")] = replacement
        writer = PdfWriter()
        writer.add_page(page)
        with destination.open("wb") as stream:
            writer.write(stream)

    @staticmethod
    def _write_operator_copy(destination: Path, mutate) -> None:
        reader = PdfReader(str(PDF))
        page = reader.pages[0]
        content = ContentStream(page.get_contents(), reader)
        mutate(content.operations)
        page[NameObject("/Contents")] = content
        writer = PdfWriter()
        writer.add_page(page)
        with destination.open("wb") as stream:
            writer.write(stream)

    def _check_copy(self, path: Path) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, "-B", str(BUILD), "--check", str(path)],
            cwd=ROOT,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="strict",
            check=False,
        )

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

    def test_rejects_replaced_or_moved_portrait(self):
        with tempfile.TemporaryDirectory(prefix="mathcase-engineering-tamper-") as directory:
            root = Path(directory)
            red = root / "red-photo.pdf"
            moved = root / "moved-photo.pdf"
            self._write_red_photo_copy(red)
            self._write_moved_photo_copy(moved)
            for tampered in (red, moved):
                result = self._check_copy(tampered)
                self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
                self.assertIn("ENGINEERING_WORK_CHECK_FAILED", result.stderr)

    def test_rejects_font_size_and_color_changes(self):
        with tempfile.TemporaryDirectory(prefix="mathcase-engineering-style-tamper-") as directory:
            root = Path(directory)
            font_size = root / "font-size.pdf"
            red_navy = root / "red-navy.pdf"
            self._write_font_size_copy(font_size)
            self._write_red_navy_copy(red_navy)
            for tampered in (font_size, red_navy):
                result = self._check_copy(tampered)
                self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
                self.assertIn("ENGINEERING_WORK_CHECK_FAILED", result.stderr)

    def test_rejects_font_shape_and_operator_sequence_changes(self):
        def change_font(operations):
            for operands, operator in operations:
                if operator == b"Tf":
                    operands[0] = NameObject("/F999")
                    return
            raise AssertionError("font operator was not found")

        def remove_ring(operations):
            for index, (_operands, operator) in enumerate(operations):
                if operator == b"c":
                    operations.pop(index)
                    return
            raise AssertionError("circle operator was not found")

        def move_panel(operations):
            for operands, operator in operations:
                if operator == b"re" and len(operands) == 4:
                    operands[0] = NumberObject(float(operands[0]) + 40)
                    return
            raise AssertionError("rectangle operator was not found")

        def change_rule_width(operations):
            for operands, operator in operations:
                if operator == b"w":
                    operands[0] = NumberObject(6)
                    return
            raise AssertionError("line-width operator was not found")

        with tempfile.TemporaryDirectory(prefix="mathcase-engineering-operators-") as directory:
            root = Path(directory)
            copies = []
            for name, mutation in (
                ("font-family.pdf", change_font),
                ("remove-ring.pdf", remove_ring),
                ("move-panel.pdf", move_panel),
                ("line-width.pdf", change_rule_width),
            ):
                path = root / name
                self._write_operator_copy(path, mutation)
                copies.append(path)
            for tampered in copies:
                result = self._check_copy(tampered)
                self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
                self.assertIn("ENGINEERING_WORK_CHECK_FAILED", result.stderr)


if __name__ == "__main__":
    unittest.main()
