"""Generate the shared fraction-receipt links used by About and Why trust."""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import re
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "mathcase" / "visitor" / "fraction-receipts.json"
PAGES = (ROOT / "mathcase" / "about.html", ROOT / "mathcase" / "why-trust.html")

LABELS = {
    "Run the checked receipt": ("genuine", "verified"),
    "Run the changed receipt": ("changed", "refused"),
    "Check the original sum": ("genuine", "verified"),
    "Check the one-digit change": ("false", "false"),
}


def _receipt(core: dict[str, object], digest_from: dict[str, object] | None = None) -> dict[str, object]:
    digest_core = core if digest_from is None else digest_from
    digest = hashlib.sha256(
        json.dumps(digest_core, ensure_ascii=True, separators=(",", ":")).encode("utf-8")
    ).hexdigest()
    return {**core, "receipt_sha256": digest}


def _token(receipt: dict[str, object]) -> str:
    return base64.urlsafe_b64encode(
        json.dumps(receipt, ensure_ascii=True, separators=(",", ":")).encode("utf-8")
    ).decode("ascii").rstrip("=")


def make_links() -> dict[str, tuple[str, str]]:
    fixture = json.loads(FIXTURE.read_text(encoding="utf-8"))
    genuine_core = {
        "schema": fixture["schema"],
        "n": fixture["n"],
        "denominators": fixture["denominators"],
        "verdict": "IDENTITY_VERIFIED",
    }
    false_core = {
        "schema": fixture["schema"],
        "n": fixture["n"],
        "denominators": fixture["changed_denominators"],
        "verdict": "IDENTITY_FALSE",
    }
    changed_core = {**genuine_core, "denominators": fixture["changed_denominators"]}
    genuine = _receipt(genuine_core)
    false = _receipt(false_core)
    changed = _receipt(changed_core, digest_from=genuine_core)
    return {
        "genuine": ("visitor/#fraction-receipt=" + _token(genuine), "verified"),
        "changed": ("visitor/#fraction-receipt=" + _token(changed), "refused"),
        "false": ("visitor/#fraction-receipt=" + _token(false), "false"),
    }


def genuine_digest() -> str:
    fixture = json.loads(FIXTURE.read_text(encoding="utf-8"))
    core = {
        "schema": fixture["schema"],
        "n": fixture["n"],
        "denominators": fixture["denominators"],
        "verdict": "IDENTITY_VERIFIED",
    }
    return str(_receipt(core)["receipt_sha256"])


ANCHOR = re.compile(
    r'(?P<open><a\b[^>]*href="visitor/#fraction-receipt=[^"]+"[^>]*>)'
    r'(?P<label>[^<]+)(?P<close></a>)',
    re.IGNORECASE,
)


def render_page(page: str, links: dict[str, tuple[str, str]]) -> str:
    def replace(match: re.Match[str]) -> str:
        label = match.group("label").strip()
        if label not in LABELS:
            return match.group(0)
        key, expected = LABELS[label]
        opening = re.sub(r'\sdata-expect="[^"]*"', "", match.group("open"))
        opening = re.sub(r'href="visitor/#fraction-receipt=[^"]+"', f'href="{links[key][0]}"', opening)
        opening = opening[:-1] + f' data-expect="{expected}">'
        return opening + match.group("label") + match.group("close")

    rendered = ANCHOR.sub(replace, page)
    rendered = re.sub(
        r'(Receipt SHA-256:\s*<code>)[0-9a-f]{64}(</code>)',
        rf'\g<1>{genuine_digest()}\g<2>',
        rendered,
    )
    if any(label in rendered and 'data-expect=' not in rendered for label in LABELS):
        raise ValueError("fraction receipt link is missing data-expect marker")
    return rendered


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    links = make_links()
    for path in PAGES:
        source = path.read_text(encoding="utf-8")
        rendered = render_page(source, links)
        if args.check:
            if rendered != source:
                raise SystemExit(f"{path.relative_to(ROOT)} is stale; run scripts/generate_fraction_receipt_links.py")
        else:
            path.write_text(rendered, encoding="utf-8", newline="\n")
    print("fraction receipt links are current")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
