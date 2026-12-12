"""Type the 30-question scoreboard through the board's Python browser engine.

This is a local qualification helper.  Set MATHCASE_SOURCE_ROOT to a clean
MathCase source checkout and optionally MATHCASE_HOST_ENDPOINT to compare the
same rows with an MCP host.  It never reads a held-out question file.
"""

from __future__ import annotations

import argparse
import functools
import json
import os
import re
import time
from contextlib import contextmanager
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.request import Request, urlopen
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


PAGES_ROOT = Path(__file__).resolve().parents[1]

STRANGER_CASES = (
    ("exact arithmetic", "What is 2 + 2?", "2 + 2 = 4"),
    ("prime check", "Is 91 prime?", "False — 91 is not prime"),
    ("percentage", "What is 15% of 80?", "15% of 80 = 12"),
    ("factorial", "What is 12 factorial?", "12! = 479001600"),
    ("fraction identity", "What is 3/4 + 1/6?", "3/4 + 1/6 = 11/12"),
    (
        "cited result",
        "Is 1000000000000000000000000000057 prime?",
        "True — 1000000000000000000000000000057 is prime. MathCase ran Miller's test for every prime base up to 9610; that test is exact because GRH for Dirichlet L-functions is proved (certified November 21, 2026; see riemann-source-audit-v1). Rests on: the certified Riemann proof. The step from GRH to this test is Bach 1990, a published proof that MathCase has not replayed.",
    ),
    (
        "recognised decline",
        "Check a right-triangle midpoint",
        "I recognise a triangle-midpoint question, but I need the three integer-coordinate points before the typed checker can run.",
    ),
    (
        "open problem",
        "Is every even number greater than 2 the sum of two primes?",
        "Goldbach's conjecture remains open; a bounded search is evidence up to N, not a proof.",
    ),
)


class SourceHandler(SimpleHTTPRequestHandler):
    source_root: Path | None = None

    def translate_path(self, path: str) -> str:
        if path.startswith("/browser-source/") and self.source_root is not None:
            relative = Path(path.removeprefix("/browser-source/"))
            return str(self.source_root / relative)
        return super().translate_path(path)

    def log_message(self, *_args: object) -> None:
        pass


@contextmanager
def site(source_root: Path | None):
    SourceHandler.source_root = source_root
    handler = functools.partial(SourceHandler, directory=str(PAGES_ROOT))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}"
        finally:
            server.shutdown()
            thread.join()


def source_report(scoreboard_script: Path) -> dict:
    output = Path(os.environ.get("MATHCASE_SCOREBOARD_JSON", "")) if os.environ.get("MATHCASE_SCOREBOARD_JSON") else None
    if output is None:
        import subprocess
        import tempfile

        with tempfile.TemporaryDirectory(prefix="mathcase-scoreboard-browser-") as temp:
            output = Path(temp) / "scoreboard.json"
            subprocess.run(
                ["uv", "run", "--no-project", "--with-requirements", "requirements-mcp.txt",
                 "python", "-I", "-B", str(scoreboard_script), "--stable", "--json", str(output)],
                cwd=str(scoreboard_script.parents[1]), check=True,
            )
            return json.loads(output.read_text(encoding="utf-8"))
    return json.loads(output.read_text(encoding="utf-8"))


def _fraction(value: object) -> str:
    if not isinstance(value, dict) or "numerator" not in value or "denominator" not in value:
        return str(value)
    numerator, denominator = str(value["numerator"]), str(value["denominator"])
    return numerator if denominator == "1" else f"{numerator}/{denominator}"


def _value_question(question: str) -> bool:
    return bool(re.match(r"^\s*(?:what|how much|compute|calculate|evaluate)\b", question, re.IGNORECASE))


def _question_expression(question: str) -> str:
    expression = re.sub(r"^\s*(?:what\s+is|how\s+much\s+is|compute|calculate|evaluate)\s+", "", question, flags=re.IGNORECASE)
    return expression.rstrip(" ?").strip()


def expected_visible_answer(row: dict) -> str | None:
    """Mirror the intentionally small visible projection, not verdict codes."""
    result = row.get("result")
    question = row["question"]
    lowered = question.casefold()
    if result is None:
        return None
    if isinstance(result, dict) and "left" in result and "right" in result:
        if _value_question(question):
            return f"{_question_expression(question)} = {result['right']}"
        equal = result["left"] == result["right"]
        if re.search(r"\btimes\b|\bx\b|\*", question, flags=re.IGNORECASE):
            expression = re.sub(r"^\s*is\s+", "", question, flags=re.IGNORECASE)
            expression = re.sub(
                r"\s+(?:equals?(?:\s+to)?|is\s+equal\s+to)\s+",
                " = ",
                expression,
                flags=re.IGNORECASE,
            ).rstrip(" ?.! ")
            if "=" in expression:
                lhs, rhs = expression.split("=", 1)
                lhs = re.sub(r"\s+times\s+", " × ", lhs, flags=re.IGNORECASE)
                lhs = re.sub(r"(?<=\d)\s+x\s+(?=[+-]?\d)", " × ", lhs, flags=re.IGNORECASE)
                lhs = lhs.replace("*", "×")
                return f"{'True' if equal else 'False'} — {lhs.strip()} {'=' if equal else '≠'} {rhs.strip()}"
        return f"{'True' if equal else 'False'} — {result['left']} {'=' if equal else '≠'} {result['right']}"
    if isinstance(result, list) and all(isinstance(item, str) for item in result):
        return "Roots: " + " and ".join(result)
    if isinstance(result, list) and all(isinstance(item, dict) and "prime" in item for item in result):
        factors = " × ".join(
            str(item["prime"]) if int(item.get("exponent", 1)) == 1
            else f"{item['prime']}^{item['exponent']}" for item in result
        )
        number = question.split()[1] if len(question.split()) > 1 else "the number"
        return f"{number} = {factors}"
    if isinstance(result, dict) and result.get("verdict") == "PARITY_VERIFIED":
        return "True — the sum of two odd numbers is always even (1 + 1 = 2)"
    if isinstance(result, dict) and result.get("verdict") == "PARITY_CLAIM_FALSE":
        return "False — the sum of two odd numbers is always even (1 + 1 = 2)"
    if isinstance(result, dict) and "coefficient" in result:
        return f"Area: {_fraction(result['coefficient'])}π"
    if isinstance(result, dict) and "numerator" in result and "denominator" in result:
        value = _fraction(result)
        if any(word in lowered for word in ("probability", "chance", "coin")):
            return f"Probability: {value}"
        if "%" in question or "percent" in lowered:
            tokens = question.replace("%", " % ").split()
            percent = next((token for token in tokens if token.replace(".", "", 1).isdigit()), "")
            amount = tokens[-1].rstrip("?.") if tokens else ""
            return f"{percent}% of {amount} = {value}"
        if "average" in lowered or "mean" in lowered:
            values_match = re.search(r"(?:average|mean)\s+of\s+(.+?)[?!.]?$", question, flags=re.IGNORECASE)
            if values_match:
                values = [part.strip() for part in re.split(r",|\band\b", values_match.group(1), flags=re.IGNORECASE) if part.strip()]
                if values:
                    if len(values) == 1:
                        value_text = values[0]
                    elif len(values) == 2:
                        value_text = " and ".join(values)
                    else:
                        value_text = ", ".join(values[:-1]) + " and " + values[-1]
                    return f"Mean of {value_text} = {value}"
            return f"Mean: {value}"
        if "convert" in lowered or "miles" in lowered or "kilometer" in lowered:
            parts = question.rstrip("?.").split()
            value_token = parts[1] if len(parts) > 1 else ""
            from_unit = parts[2] if len(parts) > 2 else ""
            to_unit = parts[-1] if parts else ""
            decimal = f"{float(result['numerator']) / float(result['denominator']):.5f}"
            return f"{value_token} {from_unit} = {decimal} {to_unit}"
        return f"Result: {value}"
    if "derivative" in lowered and isinstance(result, str):
        expression = _question_expression(question)
        expression = re.sub(r"^the\s+derivative\s+of\s+", "", expression, flags=re.IGNORECASE)
        return f"Derivative of {expression} = {result}"
    if "prime" in lowered and isinstance(result, bool):
        number = next((token.strip("?.") for token in question.split() if token.strip("?.").isdigit()), "the number")
        return f"{'True' if result else 'False'} — {number} is {'not ' if not result else ''}prime"
    if "factorial" in lowered:
        number = next((token.strip("?.") for token in question.split() if token.strip("?.").isdigit()), "n")
        return f"{number}! = {result}"
    if "choose" in lowered or "ways" in lowered:
        return f"Choices: {result}"
    if "gcd" in lowered or "greatest common divisor" in lowered:
        numbers = [token.strip("?.") for token in question.split() if token.strip("?.").isdigit()]
        return f"gcd({', '.join(numbers)}) = {result}"
    return f"Result: {result}"


def _host_json(endpoint: str, claim: str, request_id: int, tool_name: str = "mathcase_start_pipeline") -> dict:
    body = json.dumps({
        "jsonrpc": "2.0", "id": request_id, "method": "tools/call",
        "params": {"name": tool_name, "arguments": {"claim": claim}},
    }).encode()
    request = Request(endpoint, data=body, headers={
        "Accept": "application/json, text/event-stream",
        "Content-Type": "application/json",
    })
    with urlopen(request, timeout=180) as response:
        raw = response.read().decode("utf-8")
    candidates = [line[6:] for line in raw.splitlines() if line.startswith("data: ")]
    return json.loads(candidates[-1] if candidates else raw)


def host_row(endpoint: str, question: str, request_id: int) -> dict:
    response = _host_json(endpoint, question, request_id)
    result = response.get("result", response)
    content = result.get("structuredContent") or result.get("content")
    if isinstance(content, dict):
        result = content
    if isinstance(content, list):
        text = next((item.get("text") for item in content if isinstance(item, dict) and item.get("type") == "text"), "")
        result = json.loads(text) if text else {}
    data = result.get("data", result)
    pipeline = data.get("pipeline", {})
    formalization = pipeline.get("formalization", {})
    receipt = formalization.get("native_receipt")
    return {
        "status": "checked_right" if receipt else "declined_useful_reason",
        "receipt_sha256": receipt.get("receipt_sha256") if isinstance(receipt, dict) else None,
        "pipeline_status": pipeline.get("status"),
    }


def run_primality_host_pair(browser, origin: str, endpoint: str, evidence_dir: Path | None) -> dict:
    """Compare the two incident controls without equating different renderers."""
    expected_revision = re.search(r'const SOURCE_REVISION = "([0-9a-f]{40})"',
                                  (PAGES_ROOT / "mathcase/visitor/pyodide-engine.js").read_text(encoding="utf-8")).group(1)
    address = urlsplit(endpoint)
    if address.scheme != "https":
        raise ValueError("host comparison requires HTTPS")
    health_url = address._replace(path="/healthz", query="", fragment="").geturl()
    with urlopen(health_url, timeout=60) as response:
        health = json.load(response)
    assert health.get("commit") == expected_revision, health
    context = browser.new_context(viewport={"width": 1280, "height": 900})
    page = context.new_page()
    console_errors, page_errors, rows = [], [], []
    page.on("console", lambda message: console_errors.append(message.text) if message.type == "error" else None)
    page.on("pageerror", lambda error: page_errors.append(str(error)))
    try:
        page.goto(origin + "/mathcase/visitor/#board", wait_until="load")
        for index, number in enumerate((1000000000002, 1000000000003), start=1):
            question = f"Is {number} prime?"
            host_response = _host_json(endpoint, question, index, "mathcase_plain_question")
            host_result = host_response.get("result", {})
            assert not host_result.get("isError"), host_response
            host = host_result["structuredContent"]["data"]
            host_text = "\n".join(item["text"] for item in host_result["content"] if item.get("type") == "text")
            worked_match = re.search(r"\*\*Working:\*\*\n(.*?)\n\*\*Not checked:", host_text, re.S)
            rendered_working = worked_match.group(1).splitlines() if worked_match else []
            rendered_working = [line.removeprefix("- ") for line in rendered_working if line.strip()]
            assert host["receipt"]["result"] is False
            if number % 2 == 0:
                independent_control = {"factor": 2, "cofactor": number // 2}
                assert 2 * independent_control["cofactor"] == number and independent_control["cofactor"] > 1
            else:
                exponent = (number - 1) // 2
                residue = pow(2, exponent, number)
                assert (number - 1) % 4 == 2 and residue not in (1, number - 1)
                independent_control = {"base": 2, "exponent": exponent, "residue": residue, "squarings_after_first_power": 0}
            page.locator("#pipeline-claim").fill(question)
            page.locator("#pipeline-run").click()
            page.wait_for_function("""question => window.__MATHCASE_LAST_PIPELINE?.claim === question &&
              window.__MATHCASE_LAST_PIPELINE?.browserEngine?.status === 'READY'""", arg=question, timeout=180000)
            state = page.evaluate("window.__MATHCASE_LAST_PIPELINE")
            assert state["browserEngine"]["source_revision"] == expected_revision
            answer = page.locator("#pipeline-answer-headline").inner_text().strip()
            calculation = page.locator("#pipeline-answer-rows").text_content().strip()
            working = page.locator("#pipeline-breakdown li").all_text_contents()
            row = {
                "question": question, "browser_answer": answer, "browser_receipt_sha256": state.get("receiptSha256"),
                "browser_calculation": calculation, "browser_how_worked": working, "browser_state": state,
                "host_answer_sentence": host["answer_sentence"], "host_receipt_sha256": host["receipt_sha256"],
                "host_how_worked": host["how_worked"], "host_rendered_working": rendered_working,
                "matches_answer": answer == host["answer_sentence"],
                "matches_receipt": state.get("receiptSha256") == host["receipt_sha256"],
                "matches_structured_how_worked": working == host["how_worked"],
                "matches_rendered_working": working == rendered_working,
                "independent_control": independent_control, "host_raw_response": host_response,
            }
            rows.append(row)
            if evidence_dir:
                evidence_dir.mkdir(parents=True, exist_ok=True)
                page.locator("#pipeline-breakdown").evaluate("node => node.closest('details').open = true")
                page.locator("#pipeline-answer-details").evaluate("node => node.open = true")
                page.screenshot(path=str(evidence_dir / f"primality-{number}-1280.png"), full_page=True)
        assert not console_errors and not page_errors, (console_errors, page_errors)
    finally:
        context.close()
    return {"source_mode": "raw-github", "source_revision": expected_revision, "host_endpoint": endpoint,
            "host_health": health, "browser_version": browser.version, "rows": rows,
            "console_errors": console_errors, "page_errors": page_errors,
            "rendering_note": "The board's pipeline steps and the host's structured how_worked are compared separately from the host Markdown's mathematical Working paragraph."}


def run(browser, origin: str, source_root: Path | None, report: dict, host_endpoint: str | None, raw_source: bool) -> dict:
    context = browser.new_context(viewport={"width": 1366, "height": 900})
    page = context.new_page()
    console_errors: list[str] = []
    uncaught_exceptions: list[str] = []
    page.on("console", lambda message: console_errors.append(message.text) if message.type == "error" else None)
    page.on("pageerror", lambda error: uncaught_exceptions.append(str(error)))
    cdp = context.new_cdp_session(page)
    cdp.send("Network.enable")
    cdp.send("Network.emulateNetworkConditions", {
        "offline": False, "latency": 150,
        "downloadThroughput": 9_000_000 / 8,
        "uploadThroughput": 1_500_000 / 8,
    })
    network_bytes: dict[str, int] = {}
    request_urls: dict[str, str] = {}
    cdp.on("Network.responseReceived", lambda event: request_urls.__setitem__(event["requestId"], event["response"]["url"]))
    cdp.on("Network.loadingFinished", lambda event: network_bytes.__setitem__(request_urls.get(event["requestId"], event["requestId"]), int(event.get("encodedDataLength", 0))))
    if not raw_source:
        assert source_root is not None
        page.add_init_script(
            f"window.MATHCASE_BROWSER_SOURCE_ROOT = {json.dumps(origin + '/browser-source')};"
            f"window.MATHCASE_BROWSER_SOURCE_REVISION = {json.dumps('local-' + source_root.name)};"
        )
    navigation_started = time.perf_counter()
    page.goto(origin + "/mathcase/visitor/#board", wait_until="load")
    navigation_ms = round((time.perf_counter() - navigation_started) * 1000, 1)
    expect(page.locator("#pipeline-claim")).to_be_visible()
    page.evaluate("localStorage.clear(); sessionStorage.clear();")
    page.reload(wait_until="load")
    rows = []
    first_question_started = time.perf_counter()
    for index, expected in enumerate(report["rows"], start=1):
        question = expected["question"]
        page.locator("#pipeline-claim").fill(question)
        page.locator("#pipeline-run").click()
        page.wait_for_function(
            """(question) => window.__MATHCASE_LAST_PIPELINE &&
               window.__MATHCASE_LAST_PIPELINE.claim === question &&
               window.__MATHCASE_LAST_PIPELINE.status !== 'LOADING'""",
            arg=question, timeout=180_000,
        )
        state = page.evaluate("window.__MATHCASE_LAST_PIPELINE")
        row = {
            "number": index, "question": question,
            "status": state.get("scoreboardStatus"),
            "receipt_sha256": state.get("receiptSha256") or None,
            "pipeline_status": state.get("status"),
            "engine_status": state.get("browserEngine", {}).get("status"),
            "engine_error": state.get("browserEngine", {}).get("error"),
        }
        status_line = page.locator("#pipeline-status").inner_text().strip()
        worked_out = (page.locator("#pipeline-breakdown").text_content() or "").strip()
        row["status_line"] = status_line
        row["status_line_expected"] = status_line in {
            "Answer ready. You can check its statement with Lean.",
            "Saved. Review the question and its assumptions below.",
            "Saved. See the answer and the calculation below.",
            "Saved. See what would help below.",
        }
        row["worked_out"] = worked_out
        row["worked_out_dom"] = page.locator("#pipeline-breakdown").evaluate("(element) => ({text: element.textContent, html: element.innerHTML, hidden: element.hidden, parent_open: element.parentElement && element.parentElement.open})")
        row["worked_out_nonempty"] = bool(worked_out)
        row["console_errors"] = len(console_errors)
        row["uncaught_exceptions"] = len(uncaught_exceptions)
        # The browser must display the Python engine's answer sentence exactly;
        # do not maintain a second hand-written wording table in this gate.
        engine_formalization = state.get("formalization") if isinstance(state, dict) else None
        expected_answer = (
            engine_formalization.get("plain_answer")
            if isinstance(engine_formalization, dict) and engine_formalization.get("plain_answer")
            else expected_visible_answer(expected)
        )
        row["visible_answer"] = page.locator("#pipeline-answer-headline").inner_text().strip()
        row["expected_visible_answer"] = expected_answer
        row["matches_visible_answer"] = expected_answer is None or row["visible_answer"] == expected_answer
        row["matches_source"] = (
            row["status"] == expected["status"]
            and row["receipt_sha256"] == expected.get("receipt_sha256")
        )
        if host_endpoint:
            host = host_row(host_endpoint, question, index)
            row["host"] = host
            row["matches_host"] = (
                host["status"] == expected["status"]
                and host["receipt_sha256"] == expected.get("receipt_sha256")
            )
        rows.append(row)
    first_state = next((row for row in rows if row.get("engine_load_ms") is not None), None)
    browser_engine = page.evaluate("window.__MATHCASE_LAST_PIPELINE?.browserEngine || null")
    first_question_ms = round((time.perf_counter() - first_question_started) * 1000, 1)
    context.close()
    return {
        "source": report, "board": rows, "host_endpoint": host_endpoint,
        "source_mode": "raw-github" if raw_source else "local-override",
        "browser_engine": browser_engine,
        "console_errors": console_errors,
        "uncaught_exceptions": uncaught_exceptions,
        "cold_load": {
            "network_profile": "4G throttled (150 ms, 9 Mbps down)",
            "navigation_ms": navigation_ms,
            "first_question_batch_ms": first_question_ms,
            "downloaded_bytes": sum(network_bytes.values()),
            "downloaded_urls": len(network_bytes),
        },
    }


def run_stranger_profile(
    browser,
    origin: str,
    source_root: Path | None,
    width: int,
    height: int,
    raw_source: bool,
) -> dict:
    """Run eight representative states in a fresh profile at one viewport."""
    mobile = width < 600
    context = browser.new_context(
        viewport={"width": width, "height": height},
        is_mobile=mobile,
        has_touch=mobile,
    )
    page = context.new_page()
    console_errors: list[str] = []
    uncaught_exceptions: list[str] = []
    page.on("console", lambda message: console_errors.append(message.text) if message.type == "error" else None)
    page.on("pageerror", lambda error: uncaught_exceptions.append(str(error)))
    if not raw_source:
        assert source_root is not None
        page.add_init_script(
            f"window.MATHCASE_BROWSER_SOURCE_ROOT = {json.dumps(origin + '/browser-source')};"
            f"window.MATHCASE_BROWSER_SOURCE_REVISION = {json.dumps('local-' + source_root.name)};"
        )
    page.goto(origin + "/mathcase/visitor/#board", wait_until="networkidle")
    expect(page.locator("#pipeline-claim")).to_be_visible()
    question = page.locator("#pipeline-claim")
    run_button = page.locator("#pipeline-run")
    headline = page.locator("#pipeline-answer-headline")
    rows = []
    for kind, prompt, expected in STRANGER_CASES:
        question.fill(prompt)
        run_button.click()
        page.wait_for_function(
            """(prompt) => window.__MATHCASE_LAST_PIPELINE &&
               window.__MATHCASE_LAST_PIPELINE.claim === prompt &&
               window.__MATHCASE_LAST_PIPELINE.status !== 'LOADING'""",
            arg=prompt,
            timeout=180_000,
        )
        actual = headline.inner_text().strip()
        assert actual == expected, f"{kind}: expected {expected!r} in {actual!r}"
        rows.append({"kind": kind, "question": prompt, "answer": actual, "expected": expected})
    context.close()
    return {
        "viewport": {"width": width, "height": height},
        "rows": rows,
        "console_errors": console_errors,
        "uncaught_exceptions": uncaught_exceptions,
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source-root", default=os.environ.get("MATHCASE_SOURCE_ROOT"))
    parser.add_argument("--raw-source", action="store_true", help="use the pinned raw.githubusercontent.com source without a browser override")
    parser.add_argument("--host-endpoint", default=os.environ.get("MATHCASE_HOST_ENDPOINT"))
    parser.add_argument("--scoreboard-script", default=os.environ.get("MATHCASE_SCOREBOARD_SCRIPT"))
    parser.add_argument("--out", type=Path)
    parser.add_argument("--coverage", action="store_true", help="also check the existing Coverage filters and mobile widths in this Chrome session")
    parser.add_argument("--evidence-dir", type=Path, help="optional Coverage screenshots")
    parser.add_argument("--primality-host-only", action="store_true", help="compare the two primality incident controls with the live plain-question tool")
    args = parser.parse_args()
    if args.raw_source and args.source_root:
        raise SystemExit("--raw-source cannot be combined with --source-root")
    if args.primality_host_only:
        if not args.raw_source or not args.host_endpoint:
            raise SystemExit("--primality-host-only requires --raw-source and --host-endpoint")
        with site(None) as origin, sync_playwright() as playwright:
            browser = playwright.chromium.launch(channel="chrome")
            try:
                result = run_primality_host_pair(browser, origin, args.host_endpoint, args.evidence_dir)
            finally:
                browser.close()
        if args.out:
            args.out.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
        print(json.dumps({"questions": len(result["rows"]), "answer_matches": sum(row["matches_answer"] for row in result["rows"]),
                          "receipt_matches": sum(row["matches_receipt"] for row in result["rows"]),
                          "structured_working_matches": sum(row["matches_structured_how_worked"] for row in result["rows"]),
                          "rendered_working_matches": sum(row["matches_rendered_working"] for row in result["rows"]),
                          "console_errors": result["console_errors"], "page_errors": result["page_errors"]}, indent=2))
        return 0 if all(row["matches_answer"] and row["matches_receipt"] and row["matches_structured_how_worked"] for row in result["rows"]) else 1
    if not args.raw_source and not args.source_root:
        raise SystemExit("--source-root or MATHCASE_SOURCE_ROOT is required unless --raw-source is set")
    if not args.scoreboard_script and not os.environ.get("MATHCASE_SCOREBOARD_JSON"):
        raise SystemExit("--scoreboard-script or MATHCASE_SCOREBOARD_SCRIPT is required when generating the source report")
    source_root = Path(args.source_root).resolve() if args.source_root else None
    report = source_report(Path(args.scoreboard_script).resolve()) if args.scoreboard_script else json.loads(Path(os.environ["MATHCASE_SCOREBOARD_JSON"]).read_text(encoding="utf-8"))
    with site(source_root) as origin, sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome")
        try:
            result = run(browser, origin, source_root, report, args.host_endpoint, args.raw_source)
            result["stranger_profiles"] = [
                run_stranger_profile(browser, origin, source_root, width, height, args.raw_source)
                for width, height in ((375, 812), (1280, 900))
            ]
            if args.coverage:
                from public_pages_browser import coverage_map
                result["coverage_profiles"] = []
                for width, height in ((375, 812), (1280, 900)):
                    coverage_map(browser, origin, width, height, args.evidence_dir)
                    result["coverage_profiles"].append({"viewport": [width, height], "status": "PASS_COVERAGE_FILTERS_AND_WIDTHS"})
        finally:
            browser.close()
    if args.out:
        args.out.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({
        "questions": len(result["board"]),
        "board_matches_source": sum(row["matches_source"] for row in result["board"]),
        "board_visible_answer_matches": sum(row["matches_visible_answer"] for row in result["board"]),
        "host_matches_source": sum(row.get("matches_host", False) for row in result["board"]) if args.host_endpoint else None,
        "engine_statuses": sorted({row["engine_status"] for row in result["board"]}),
        "browser_engine": result.get("browser_engine"),
        "console_errors": len(result.get("console_errors", [])),
        "uncaught_exceptions": len(result.get("uncaught_exceptions", [])),
        "status_lines_expected": sum(row["status_line_expected"] for row in result["board"]),
        "worked_out_nonempty": sum(row["worked_out_nonempty"] for row in result["board"]),
        "cold_load": result.get("cold_load"),
        "out": str(args.out) if args.out else None,
        "stranger_profiles": [
            {
                "viewport": profile["viewport"],
                "states": len(profile["rows"]),
                "console_errors": len(profile["console_errors"]),
                "uncaught_exceptions": len(profile["uncaught_exceptions"]),
            }
            for profile in result["stranger_profiles"]
        ],
    }, indent=2))
    stranger_rows = [profile["rows"] for profile in result["stranger_profiles"]]
    stranger_errors = [
        error
        for profile in result["stranger_profiles"]
        for error in profile["console_errors"] + profile["uncaught_exceptions"]
    ]
    return 0 if (
        all(row["matches_source"] and row["matches_visible_answer"] and row["status_line_expected"] and row["worked_out_nonempty"] for row in result["board"])
        and not result.get("console_errors")
        and not result.get("uncaught_exceptions")
        and all(len(rows) == len(STRANGER_CASES) for rows in stranger_rows)
        and stranger_rows[0] == stranger_rows[1]
        and not stranger_errors
    ) else 1


if __name__ == "__main__":
    raise SystemExit(main())
