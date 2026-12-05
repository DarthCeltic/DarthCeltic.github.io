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
import time
from contextlib import contextmanager
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.request import Request, urlopen

from playwright.sync_api import expect, sync_playwright


PAGES_ROOT = Path(__file__).resolve().parents[1]
SCOREBOARD_SCRIPT = Path(os.environ.get(
    "MATHCASE_SCOREBOARD_SCRIPT",
    "C:/Users/ryang/.codex/worktrees/mcp-question-coverage-live/public-repo/scripts/plain_question_scoreboard.py",
))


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
def site(source_root: Path):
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


def source_report() -> dict:
    output = Path(os.environ.get("MATHCASE_SCOREBOARD_JSON", "")) if os.environ.get("MATHCASE_SCOREBOARD_JSON") else None
    if output is None:
        import subprocess
        import tempfile

        with tempfile.TemporaryDirectory(prefix="mathcase-scoreboard-browser-") as temp:
            output = Path(temp) / "scoreboard.json"
            subprocess.run(
                ["uv", "run", "--no-project", "--with-requirements", "requirements-mcp.txt",
                 "python", "-I", "-B", str(SCOREBOARD_SCRIPT), "--stable", "--json", str(output)],
                cwd=str(SCOREBOARD_SCRIPT.parents[1]), check=True,
            )
            return json.loads(output.read_text(encoding="utf-8"))
    return json.loads(output.read_text(encoding="utf-8"))


def _host_json(endpoint: str, claim: str, request_id: int) -> dict:
    body = json.dumps({
        "jsonrpc": "2.0", "id": request_id, "method": "tools/call",
        "params": {"name": "mathcase_start_pipeline", "arguments": {"claim": claim}},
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


def run(browser, origin: str, source_root: Path, report: dict, host_endpoint: str | None) -> dict:
    context = browser.new_context(viewport={"width": 1366, "height": 900})
    page = context.new_page()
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
        "browser_engine": browser_engine,
        "cold_load": {
            "network_profile": "4G throttled (150 ms, 9 Mbps down)",
            "navigation_ms": navigation_ms,
            "first_question_batch_ms": first_question_ms,
            "downloaded_bytes": sum(network_bytes.values()),
            "downloaded_urls": len(network_bytes),
        },
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source-root", default=os.environ.get("MATHCASE_SOURCE_ROOT"))
    parser.add_argument("--host-endpoint", default=os.environ.get("MATHCASE_HOST_ENDPOINT"))
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    if not args.source_root:
        raise SystemExit("--source-root or MATHCASE_SOURCE_ROOT is required")
    source_root = Path(args.source_root).resolve()
    report = source_report()
    with site(source_root) as origin, sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome")
        try:
            result = run(browser, origin, source_root, report, args.host_endpoint)
        finally:
            browser.close()
    if args.out:
        args.out.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({
        "questions": len(result["board"]),
        "board_matches_source": sum(row["matches_source"] for row in result["board"]),
        "host_matches_source": sum(row.get("matches_host", False) for row in result["board"]) if args.host_endpoint else None,
        "engine_statuses": sorted({row["engine_status"] for row in result["board"]}),
        "browser_engine": result.get("browser_engine"),
        "cold_load": result.get("cold_load"),
        "out": str(args.out) if args.out else None,
    }, indent=2))
    return 0 if all(row["matches_source"] for row in result["board"]) else 1


if __name__ == "__main__":
    raise SystemExit(main())
