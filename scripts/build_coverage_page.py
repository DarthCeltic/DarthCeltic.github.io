"""Render and verify the coverage table from the pinned engine output."""

from __future__ import annotations

import argparse
import html
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
MAP_PATH = ROOT / "mathcase" / "coverage-map.json"
PAGE_PATH = ROOT / "mathcase" / "coverage.html"
START = "<!-- coverage:generated:start -->"
END = "<!-- coverage:generated:end -->"
SOURCE_START = "<!-- coverage-source:generated:start -->"
SOURCE_END = "<!-- coverage-source:generated:end -->"

STATE_LABELS = {
    "answers": "Answers",
    "checked_structured_not_plain": "Typed check available; plain wording not yet",
    "recognised_not_yet_checkable": "Recognised, not yet checkable",
    "not_yet": "Not yet",
}


def _load() -> dict:
    return json.loads(MAP_PATH.read_text(encoding="utf-8"))


def _render_rows(data: dict) -> str:
    rows = []
    for entry in data["entries"]:
        examples = "<br>".join(html.escape(item) for item in entry["examples"])
        rows.append(
            "            <tr>"
            f"<th scope=\"row\">{html.escape(entry['kind'])}</th>"
            f"<td>{html.escape(STATE_LABELS[entry['state']])}</td>"
            f"<td>{examples}</td>"
            f"<td>{html.escape(entry['checked_by'])}</td>"
            f"<td>{html.escape(entry['boundary'])}</td>"
            "</tr>"
        )
    return "\n".join(rows)


def render(page: str, payload: dict) -> str:
    if START not in page or END not in page:
        raise ValueError("coverage page is missing generated row markers")
    if SOURCE_START not in page or SOURCE_END not in page:
        raise ValueError("coverage page is missing generated source markers")
    data = payload["data"]
    rows = f"{START}\n{_render_rows(data)}\n          {END}"
    source = (
        f"{SOURCE_START}\n          <code>{html.escape(payload['source_revision'])}</code>"
        f" · <code>{html.escape(payload['engine_source'])}</code>\n          {SOURCE_END}"
    )
    before, remainder = page.split(START, 1)
    _, after = remainder.split(END, 1)
    page = before + rows + after
    before, remainder = page.split(SOURCE_START, 1)
    _, after = remainder.split(SOURCE_END, 1)
    return before + source + after


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true", help="fail if the page is not generated from the map")
    args = parser.parse_args()
    payload = _load()
    expected = render(PAGE_PATH.read_text(encoding="utf-8"), payload)
    current = PAGE_PATH.read_text(encoding="utf-8")
    if args.check:
        if current != expected:
            raise SystemExit("coverage.html differs from the pinned engine coverage map; run this script after updating the map")
        return 0
    PAGE_PATH.write_text(expected, encoding="utf-8", newline="\n")
    return 0


if __name__ == "__main__":
    main()
