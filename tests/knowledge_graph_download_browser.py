"""Offline browser checks using only the already published public-slice-v1 bytes."""
import argparse
import hashlib
import json
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from question_address_browser import ORIGIN, ROOT, routed_context

PIN = "82668e1d58873982226d137339945a30ca4ee895"
RAW = f"https://raw.githubusercontent.com/DarthCeltic/MathCase/{PIN}/reproduction/m15-m20-r2/evidence/knowledge-graph/public-slice-v1/"
DATA = ROOT / "mathcase/evidence/knowledge-graph/public-slice-v1"
FILES = {"manifest.json", "manifest.sha256", "index.jsonl", "records.jsonl", "records.sha256"}


def context_for(browser, width, corrupt=False):
    context, _ = routed_context(browser, viewport={"width": width, "height": 850})
    requests = []
    context.on("request", lambda request: requests.append(request.url))

    def source(route):
        name = urlsplit(route.request.url).path.rsplit("/", 1)[-1]
        assert name in FILES
        payload = (DATA / name).read_bytes()
        if corrupt and name == "records.jsonl":
            payload = bytes([payload[0] ^ 1]) + payload[1:]
        route.fulfill(body=payload, headers={"Access-Control-Allow-Origin": "*"}, content_type="application/octet-stream")

    context.route(RAW + "*", source)
    return context, requests


def run(browser, width):
    context, requests = context_for(browser, width)
    page = context.new_page()
    page.goto(ORIGIN + "/mathcase/knowledge-graph.html", wait_until="networkidle")
    button = page.locator("#download-graph")
    expect(button).to_be_disabled()
    assert not any(url.startswith(RAW) for url in requests)
    page.locator("#load-graph").click()
    expect(button).to_be_enabled(timeout=30000)
    page.locator("#graph-search").fill("unshared-local-search")
    with page.expect_download(timeout=30000) as download_event:
        button.click()
    download = download_event.value
    assert download.suggested_filename == "mathcase-public-graph.json"
    payload = Path(download.path()).read_bytes()
    graph = json.loads(payload)
    assert graph["directed"] is True and graph["multigraph"] is True
    assert len([node for node in graph["nodes"] if node["type"] == "theorem_record"]) == 4262
    assert len(graph["links"]) == 8524
    assert graph["graph"]["mathematical_replay"] is False
    assert b"unshared-local-search" not in payload
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1"), width
    assert all(url.startswith(ORIGIN) or url.startswith(RAW) for url in requests)
    assert len([url for url in requests if url.startswith(RAW)]) == 5
    digest = hashlib.sha256(payload).hexdigest()
    counts = {kind: sum(node["type"] == kind for node in graph["nodes"]) for kind in ["theorem_record", "recorded_source", "recorded_receipt_row"]}
    context.close()
    print(f"{width}px: gated public download, all4262 records,8524 typed links, no tracking/query export, no overflow PASS", flush=True)
    return {"width": width, "sha256": digest, "bytes": len(payload), "counts": counts}


def rejected(browser):
    context, requests = context_for(browser, 375, corrupt=True)
    page = context.new_page()
    downloads = []
    page.on("download", lambda download: downloads.append(download))
    page.goto(ORIGIN + "/mathcase/knowledge-graph.html", wait_until="networkidle")
    page.locator("#download-graph").dispatch_event("click")
    expect(page.locator("#graph-status")).to_contain_text("Load and verify")
    page.locator("#load-graph").click()
    expect(page.locator("#graph-status")).to_contain_text("checksum chain", timeout=30000)
    expect(page.locator("#download-graph")).to_be_disabled()
    page.locator("#download-graph").dispatch_event("click")
    assert not downloads
    assert all(url.startswith(ORIGIN) or url.startswith(RAW) for url in requests)
    context.close()
    print("corrupt same-size snapshot and export-before-load: refused, no download PASS", flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--evidence", type=Path)
    args = parser.parse_args()
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        try:
            results = [run(browser, width) for width in [320, 375, 390, 1280]]
            assert len({row["sha256"] for row in results}) == 1
            rejected(browser)
            if args.evidence:
                args.evidence.write_text(json.dumps({"snapshot_commit": PIN, "runs": results, "corrupt_refused": True}, indent=2) + "\n", encoding="utf-8")
        finally:
            browser.close()


if __name__ == "__main__":
    main()
