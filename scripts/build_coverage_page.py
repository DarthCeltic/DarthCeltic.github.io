"""Render and verify the coverage table from the recorded engine output."""

from __future__ import annotations

import argparse
import hashlib
import html
import io
import json
import re
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
from urllib.parse import quote


ROOT = Path(__file__).resolve().parents[1]
MAP_PATH = ROOT / "mathcase" / "coverage-map.json"
PAGE_PATH = ROOT / "mathcase" / "coverage.html"
ROOT_PAGE_PATH = ROOT / "index.html"
HOME_PAGE_PATH = ROOT / "mathcase" / "index.html"
START = "<!-- coverage:generated:start -->"
END = "<!-- coverage:generated:end -->"
SOURCE_START = "<!-- coverage-source:generated:start -->"
SOURCE_END = "<!-- coverage-source:generated:end -->"
ROOT_START = "<!-- mathcase-coverage:root-start -->"
ROOT_END = "<!-- mathcase-coverage:root-end -->"
ROOT_COVERAGE_START = "<!-- mathcase-coverage:home-start -->"
ROOT_COVERAGE_END = "<!-- mathcase-coverage:home-end -->"

STATE_LABELS = {
    "answers": "Ask in plain words",
    "checked_structured_not_plain": "Ask in a set form (through the connector)",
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


def _load() -> dict:
    return json.loads(MAP_PATH.read_text(encoding="utf-8"))


TASK_GROUPS = (
    "Calculate and compare", "Work with numbers", "Solve and transform",
    "Measure and model", "Explore a claim",
)


def _task_group(kind: str) -> str:
    if any(word in kind for word in ("research", "guided", "finite claims")):
        return "Explore a claim"
    if any(word in kind for word in ("geometry", "circle", "triangle", "ratios", "motion", "conversion", "statistics", "probability")):
        return "Measure and model"
    if any(word in kind for word in ("polynomial", "factorization", "linear", "inequalities", "calculus", "derivatives", "antiderivatives", "integrals", "tangent", "matrix", "determinants", "lines through")):
        return "Solve and transform"
    if any(word in kind for word in ("prime", "primality", "Mersenne", "idoneal", "Robin", "properties", "gcd", "modular", "congruences", "divisibility", "combinations", "factorials", "base conversion")):
        return "Work with numbers"
    return "Calculate and compare"


def _short_boundary(entry: dict) -> str:
    if entry["kind"] == "bounded primality":
        return "Whole numbers up to 1,000 digits; prime certificates up to 85 digits. The receipt names the evidence used for your input."
    text = _visitor_text(entry["boundary"])
    first = text.split(";", 1)[0]
    return first if len(first) <= 180 else first[:177].rsplit(" ", 1)[0] + "…"


def _boundary_text(entry: dict) -> str:
    if entry["kind"] == "bounded primality":
        return (
            "Whole numbers up to 1,000 digits. The path depends on the input: exact computation for small values, "
            "a published finite primality bound for some larger values, or a Miller certificate using the "
            "upstream-certified Dirichlet L-function result and Bach's published cutoff. MathCase has not replayed "
            "those proofs. Prime certificates are limited to 85 digits; above that, a composite witness may be "
            "returned, otherwise the check declines. Mersenne-form inputs use the Lucas–Lehmer path described "
            "separately. The receipt names the evidence used for that input. MathCase's four-file Riemann audit "
            "checks source identity only."
        )
    return _visitor_text(entry["boundary"]).replace(
        "certified upstream (riemann-source-audit-v1)",
        "certified upstream (see the independent verification linked below)",
    )


def _method_text(entry: dict) -> str:
    if entry["kind"] == "bounded primality":
        return (
            "The selected path is recorded in the receipt: exact computation, the published finite bound, "
            "a Miller certificate using the cited results, or the Lucas–Lehmer test for a Mersenne number."
        )
    return _visitor_text(entry["checked_by"])


def _render_rows(data: dict) -> str:
    groups = []
    for group in TASK_GROUPS:
        entries = [entry for entry in data["entries"] if _task_group(entry["kind"]) == group]
        cards = []
        for entry in entries:
            kind = str(entry["kind"])
            slug = re.sub(r"[^a-z0-9]+", "-", kind.lower()).strip("-")
            examples = [_visitor_text(item) for item in entry["examples"]]
            search = " ".join([kind, group, *examples, _boundary_text(entry), _method_text(entry)])
            extra_examples = "".join(f"<li><code>{html.escape(item)}</code></li>" for item in examples[1:])
            more = f"<h4>Other examples</h4><ul>{extra_examples}</ul>" if extra_examples else ""
            primary = f"<p class=\"coverage-example\"><span>Example</span><code>{html.escape(examples[0])}</code></p>" if examples else ""
            action = (
                f'<a class="coverage-action" href="visitor/?question={quote(entry["examples"][0])}#board">Try this question</a>'
                if entry["state"] == "answers" and examples else
                '<a class="coverage-action" href="connect/">Use in your chat</a>' if entry["state"] == "checked_structured_not_plain" else
                '<a class="coverage-action" href="explore.html">Explore the evidence</a>' if entry["state"] == "not_yet" else
                '<a class="coverage-action" href="visitor/#board">Add the missing input</a>'
            )
            cards.append(
                f'<article class="coverage-card" id="coverage-{slug}" data-coverage-card data-state="{html.escape(entry["state"])}" data-search="{html.escape(search.lower())}">'
                f'<h3>{html.escape(kind)}</h3><p class="coverage-state">{html.escape(STATE_LABELS[entry["state"]])}</p>'
                f'{primary}<p class="coverage-limit">{html.escape(_short_boundary(entry))}</p>{action}'
                f'<details class="coverage-check"><summary>Method and limits: {html.escape(kind)}</summary>'
                f'<h4>How it is checked</h4><p>{html.escape(_method_text(entry))}</p>'
                f'<h4>Full limits and assumptions</h4><p>{html.escape(_boundary_text(entry))}</p>{more}</details></article>'
            )
        groups.append(
            f'<details class="coverage-group" data-coverage-group><summary><span>{html.escape(group)}</span><span data-coverage-group-count>{len(entries)} kinds</span></summary>'
            f'<div class="coverage-grid">{"".join(cards)}</div></details>'
        )
    return "\n".join(groups)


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


def _root_summary(payload: dict) -> str:
    entries = payload["data"]["entries"]
    counts = {state: sum(entry["state"] == state for entry in entries) for state in STATE_LABELS}
    answers_verb = "answers" if counts["answers"] == 1 else "answer"
    structured_verb = "checks" if counts["checked_structured_not_plain"] == 1 else "check"
    recognised_verb = "is" if counts["recognised_not_yet_checkable"] == 1 else "are"
    not_yet_verb = "is" if counts["not_yet"] == 1 else "are"
    return (
        f"{len(entries)} kinds of math: {counts['answers']} {answers_verb} questions in plain words, "
        f"{counts['checked_structured_not_plain']} more {structured_verb} a set form through the connector, "
        f"{counts['recognised_not_yet_checkable']} {recognised_verb} recognised but need more input, "
        f"and {counts['not_yet']} {not_yet_verb} not checked yet"
    )


def render_root(page: str, payload: dict) -> str:
    if ROOT_START not in page or ROOT_END not in page:
        raise ValueError("index.html is missing generated coverage markers")
    before, remainder = page.split(ROOT_START, 1)
    _, after = remainder.split(ROOT_END, 1)
    return before + ROOT_START + _root_summary(payload) + ROOT_END + after


def _render_coverage_pitch(payload: dict) -> str:
    entries = payload["data"]["entries"]
    answer_rows = []
    not_yet_rows = []
    structured_count = 0
    for entry in entries:
        example = _visitor_text(entry["examples"][0]) if entry.get("examples") else ""
        row = f"<li><strong>{html.escape(str(entry['kind']))}</strong> — {html.escape(example)}</li>"
        if entry["state"] == "answers":
            answer_rows.append(row)
        elif entry["state"] == "checked_structured_not_plain":
            structured_count += 1
        else:
            reason = html.escape(str(entry.get("boundary", "This kind needs more input before a check can run.")))
            not_yet_rows.append(
                f"<li><strong>{html.escape(str(entry['kind']))}</strong> — {reason}</li>"
            )
    answer_html = "\n".join(answer_rows)
    not_yet_html = "\n".join(not_yet_rows)
    declines = (
        f"<li><strong>{structured_count} kinds</strong> are available through a set form or connector. "
        f"<a href=\"coverage.html\">See the full coverage map</a>.</li>\n{not_yet_html}"
    )
    block = (
        f"{ROOT_COVERAGE_START}\n"
        f"    <section class=\"home-section sc-coverage-pitch\" aria-labelledby=\"coverage-pitch-heading\">\n"
        f"      <h2 id=\"coverage-pitch-heading\">What it can do today / what it declines</h2>\n"
        f"      <div class=\"sc-coverage-pitch-columns\">\n"
        f"        <div><h3>Can do</h3><ul>\n{answer_html}\n        </ul></div>\n"
        f"        <div><h3>Declines or needs more input</h3><ul>\n{declines}\n        </ul></div>\n"
        f"      </div>\n"
        f"    </section>\n"
        f"    {ROOT_COVERAGE_END}"
    )
    return block


def render_home(page: str, payload: dict) -> str:
    if ROOT_COVERAGE_START not in page or ROOT_COVERAGE_END not in page:
        raise ValueError("mathcase/index.html is missing generated coverage pitch markers")
    before, remainder = page.split(ROOT_COVERAGE_START, 1)
    _, after = remainder.split(ROOT_COVERAGE_END, 1)
    return before + _render_coverage_pitch(payload) + after


def board_pin_outputs(revision: str) -> dict[Path, str]:
    """Pin the board files in this tree to a source revision: engine literals and cache labels."""
    outputs: dict[Path, str] = {}
    visitor = ROOT / "mathcase" / "visitor"
    engine_path = visitor / "pyodide-engine.js"
    engine = engine_path.read_text(encoding="utf-8")
    engine, count = re.subn(r'(const SOURCE_REVISION = ")[0-9a-f]{40}(";)', rf'\g<1>{revision}\2', engine)
    if count != 1:
        raise ValueError("browser engine must have exactly one source revision")
    worker_digest = hashlib.sha256((visitor / "pyodide-worker.js").read_text(encoding="utf-8").encode()).hexdigest()
    engine, count = re.subn(r'(const WORKER_EXPECTED_SHA256 = ")[0-9a-f]{64}(";)', rf'\g<1>{worker_digest}\2', engine)
    if count != 1:
        raise ValueError("browser engine must have exactly one worker digest")
    outputs[engine_path] = engine
    board_path = visitor / "index.html"

    def cache_label(match: re.Match[str]) -> str:
        asset = (visitor / match[1]).resolve()
        if not asset.is_relative_to(ROOT.resolve()):
            raise ValueError("board cache asset is outside the site")
        content = outputs.get(asset)
        if content is None:
            content = asset.read_text(encoding="utf-8")
        digest = hashlib.sha256(content.encode()).hexdigest()[:16]
        return f'{match[1]}?v={revision}-{digest}'

    board, count = re.subn(r'([^"\s]+)\?v=(?:@STAMP|[0-9a-f]{40}-[0-9a-f]{7,64})', cache_label, board_path.read_text(encoding="utf-8"))
    if count != 7:
        raise ValueError("board must have exactly seven source-bound cache labels")
    outputs[board_path] = board
    return outputs


def source_pin_outputs(repo: Path, revision: str) -> tuple[dict, dict[Path, str]]:
    """Read one public Git revision; pin the board files already in this tree."""
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from sync_mathcase_visitor import normalized_origin, run_git, verify_commit

    normalized_origin(repo)
    verify_commit(repo, revision)
    archive = run_git(repo, "archive", "--format=tar", revision, "mathcase/")
    with tempfile.TemporaryDirectory(prefix="mathcase-coverage-source-") as temporary:
        with tarfile.open(fileobj=io.BytesIO(archive)) as source:
            source.extractall(temporary, filter="data")
        program = (
            "import json,sys; sys.path.insert(0,sys.argv[1]); "
            "from mathcase.connect.coverage import get_map; "
            "print(json.dumps(get_map()))"
        )
        payload = json.loads(subprocess.check_output(
            [sys.executable, "-I", "-B", "-c", program, temporary],
            text=True, encoding="utf-8",
        ))
    payload.update(source_revision=revision, engine_source="mathcase/connect/coverage.py")
    manifest = json.loads(run_git(repo, "show", f"{revision}:deploy/mcp-bundle/manifest.json").decode("utf-8"))
    version = str(manifest["version"])
    if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version):
        raise ValueError("source manifest has no plain version number")
    payload["bundle_version"] = version
    outputs = {MAP_PATH: json.dumps(payload, ensure_ascii=False, indent=2) + "\n"}
    outputs.update(board_pin_outputs(revision))
    import build_structured_door
    connect = ROOT / "mathcase" / "connect" / "index.html"
    outputs[connect] = build_structured_door.update(connect.read_text(encoding="utf-8"), build_structured_door.render(payload))
    return payload, outputs


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true", help="fail if the page is not generated from the map")
    parser.add_argument("--source-repo", type=Path, help="public MathCase Git checkout; files are read from the exact revision")
    parser.add_argument("--source-revision", help="full public source revision to record in the map, browser and cache labels")
    args = parser.parse_args()
    if bool(args.source_repo) != bool(args.source_revision):
        parser.error("--source-repo and --source-revision must be supplied together")
    payload, source_outputs = source_pin_outputs(args.source_repo, args.source_revision) if args.source_repo else (_load(), {})
    expected = render(PAGE_PATH.read_text(encoding="utf-8"), payload)
    current = PAGE_PATH.read_text(encoding="utf-8")
    expected_root = render_root(ROOT_PAGE_PATH.read_text(encoding="utf-8"), payload)
    current_root = ROOT_PAGE_PATH.read_text(encoding="utf-8")
    expected_home = render_home(HOME_PAGE_PATH.read_text(encoding="utf-8"), payload)
    current_home = HOME_PAGE_PATH.read_text(encoding="utf-8")
    if args.check:
        for path, expected_source in source_outputs.items():
            if path.read_text(encoding="utf-8") != expected_source:
                raise SystemExit(f"{path.relative_to(ROOT)} differs from the exact public source pin; regenerate with the same source arguments")
        if current != expected:
            raise SystemExit("coverage.html differs from the recorded engine coverage map; run this script after updating the map")
        if current_root != expected_root:
            raise SystemExit("index.html differs from the recorded engine coverage map; run this script after updating the map")
        if current_home != expected_home:
            raise SystemExit("mathcase/index.html differs from the recorded engine coverage map; run this script after updating the map")
        return 0
    for path, content in source_outputs.items():
        path.write_text(content, encoding="utf-8", newline="\n")
    PAGE_PATH.write_text(expected, encoding="utf-8", newline="\n")
    ROOT_PAGE_PATH.write_text(expected_root, encoding="utf-8", newline="\n")
    HOME_PAGE_PATH.write_text(expected_home, encoding="utf-8", newline="\n")
    return 0


if __name__ == "__main__":
    main()
