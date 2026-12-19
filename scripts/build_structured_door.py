"""Render the static connect-page structured door from the recorded coverage map."""

from __future__ import annotations

import argparse
import html
import json
import re
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
MAP_PATH = ROOT / "mathcase" / "coverage-map.json"
PAGE_PATH = ROOT / "mathcase" / "connect" / "index.html"
START = "<!-- STRUCTURED-DOOR:START -->"
END = "<!-- STRUCTURED-DOOR:END -->"

STATE_LABELS = {
    "answers": "Ask in plain words",
    "checked_structured_not_plain": "Ask in a set form",
    "recognised_not_yet_checkable": "Needs more input",
    "not_yet": "Not yet",
}


_IDENTIFIER = re.compile(r"[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)+")


def _visitor_text(value: object) -> str:
    """Use visitor language for generated prose without changing map data."""
    protected: dict[str, str] = {}

    def protect(match: re.Match[str]) -> str:
        key = f"\x00{len(protected)}\x00"
        protected[key] = match.group(0)
        return key

    text = str(value)
    set_form = re.fullmatch(r"kind=([^,]+), problem='(.*?)', answer='(.*)'", text)
    if set_form:
        text = f"{set_form.group(1)}: {set_form.group(2)} → {set_form.group(3)}"
    text = text.replace(
        "ordered provider-free session records linked to checked checker receipts",
        "ordered session records linked to checked receipts",
    ).replace(
        "ordered provider-free session records linked to replayed checker receipts",
        "ordered session records linked to checked receipts",
    )
    text = _IDENTIFIER.sub(protect, text)
    replacements = (
        ("provider-free", "without an AI service"),
        ("provider", "AI service"),
        ("replayable receipt", "receipt you can check again"),
        ("receipt replay", "receipt check"),
        ("replayed", "checked"),
        ("replay", "check again"),
        ("bounded", "finite"),
        ("typed", "set-form"),
        ("pinned", "recorded"),
        ("deterministic", "exact"),
        ("artifact", "record"),
        ("canonical", "standard form"),
        ("surface", "page"),
        ("slice", "part"),
        ("boundary", "limit"),
    )
    for old, new in replacements:
        text = text.replace(old, new).replace(old.title(), new.title())
    text = text.replace("ordered without an AI service session records linked to checked checker receipts", "ordered session records linked to checked receipts")
    text = text.replace("check agained", "checked")
    text = " ".join(text.split())
    for key, value in protected.items():
        text = text.replace(key, value)
    return text


def render(payload: dict) -> str:
    data = payload["data"]
    entries = data["entries"]
    rows = []
    for entry in entries:
        examples = "".join(f"<li><code>{html.escape(_visitor_text(str(example)))}</code></li>" for example in entry["examples"])
        rows.append(
            "<details class=\"structured-door-row\">"
            f"<summary><span>{html.escape(str(entry['kind']))}</span>"
            f"<span class=\"structured-door-state\">{html.escape(STATE_LABELS.get(str(entry['state']), str(entry['state'])))}</span></summary>"
            f"<p>{html.escape(_visitor_text(entry['checked_by']))}</p>"
            f"<p><strong>Limits:</strong> {html.escape(_visitor_text(entry['boundary']))}</p>"
            f"<ul>{examples}</ul></details>"
        )
    return (
        f"{START}\n"
        f"<p class=\"structured-door-pin\"><strong>From MathCase source:</strong> "
        f"<a href=\"https://github.com/DarthCeltic/MathCase/commit/{html.escape(str(payload['source_revision']))}\"><code>{html.escape(str(payload['source_revision'])[:8])}</code></a>"
        + (f" · version in that source: <code>{html.escape(str(payload['bundle_version']))}</code>" if payload.get("bundle_version") else "")
        + "</p>\n"
        "<div class=\"structured-door-table\">"
        + "".join(rows)
        + "</div>\n"
        f"{END}"
    )


def update(page: str, block: str) -> str:
    start = page.find(START)
    end = page.find(END)
    if start < 0 or end < 0 or end < start:
        raise SystemExit("connect page is missing structured-door markers")
    end += len(END)
    return page[:start] + block + page[end:]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    payload = json.loads(MAP_PATH.read_text(encoding="utf-8"))
    page = PAGE_PATH.read_text(encoding="utf-8")
    expected = update(page, render(payload))
    if args.check:
        if expected != page:
            print("STRUCTURED_DOOR_OUT_OF_DATE")
            return 1
        print(f"PASS_STRUCTURED_DOOR {len(payload['data']['entries'])}")
        return 0
    PAGE_PATH.write_text(expected, encoding="utf-8", newline="\n")
    print(f"WROTE_STRUCTURED_DOOR {len(payload['data']['entries'])}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
