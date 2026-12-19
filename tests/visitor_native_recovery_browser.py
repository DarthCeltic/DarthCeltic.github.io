"""Focused real-worker recovery/copy check on independently invented arithmetic.

Uses the existing local site harness and the board's pinned public source/CDN.
No hosted mathematical service, model or Lean call is requested.
"""
import argparse
import json
from pathlib import Path
from urllib.parse import unquote

from playwright.sync_api import expect, sync_playwright
from fraction_share_browser import site


def run(browser, origin):
    context = browser.new_context(viewport={"width": 1280, "height": 900}, permissions=["clipboard-read", "clipboard-write"])
    requests = []
    context.on("request", lambda r: requests.append((r.url, r.headers, r.post_data or "")))
    page = context.new_page()
    page.goto(origin + "/mathcase/visitor/#board", wait_until="domcontentloaded")
    page.locator("#new-case").click()
    question = page.locator("#pipeline-claim")
    headline = page.locator("#pipeline-answer-headline")
    question.fill("What is 16 + 27?")
    page.locator("#pipeline-run").click()
    expect(headline).to_have_text("16 + 27 = 43", timeout=120000)
    diagnostics = page.evaluate("window.MathCasePyodide.diagnostics()")
    assert diagnostics["sourceRevision"] == "cc3756695d1917f23f2cecb5637ed04d67063dad"
    assert diagnostics["execution"] == "web-worker" and diagnostics["status"] == "READY"
    first = page.evaluate("window.__MATHCASE_LAST_PIPELINE.nativeReceipt.receipt_sha256")
    assert page.evaluate("window.__MATHCASE_LAST_PIPELINE.nativeReceipt.left") == "43"
    page.locator("#keep-case").click()
    page.locator("#pipeline-entry").evaluate("el => el.open=true")
    question.fill("What is 16 + 28?")
    expect(page.locator("#pipeline-result")).to_be_hidden()
    expect(page.locator("#draft-check-note")).to_contain_text("not been checked")
    page.locator("#pipeline-run").click()
    expect(headline).to_have_text("16 + 28 = 44")
    assert page.evaluate("window.__MATHCASE_LAST_PIPELINE.nativeReceipt.left") == "44"
    second = page.evaluate("window.__MATHCASE_LAST_PIPELINE.nativeReceipt.receipt_sha256")
    assert first != second
    page.locator("#pipeline-answer-details").evaluate("el=>el.open=true")
    page.locator("#pipeline-native-replay-button").click()
    expect(page.locator("#pipeline-native-replay-status")).to_contain_text("Receipt verified by replay", timeout=30000)
    print("Actual pinned worker: changed arithmetic and fresh receipt replay PASS", flush=True)

    page.locator("#new-case").click()
    question.fill("What is 2^256?")
    page.locator("#pipeline-run").click()
    # Public v2 arithmetic permits exponents only through100. Keep that refusal;
    # an independently generated78-digit literal is inside its component bound.
    expect(headline).to_have_text("I can't check this one yet")
    assert not page.evaluate("window.__MATHCASE_LAST_PIPELINE.nativeReceipt")
    page.locator("#new-case").click()
    question.fill(f"What is {2**256} + 1?")
    page.locator("#pipeline-run").click()
    expected = str(2**256 + 1)
    expect(headline).to_contain_text(expected)
    assert page.evaluate("window.__MATHCASE_LAST_PIPELINE.nativeReceipt.left") == expected
    page.locator("#pipeline-copy-answer").click()
    assert expected in page.evaluate("navigator.clipboard.readText()")
    page.evaluate("() => {navigator.clipboard.writeText=async()=>{throw new Error('clipboard denied')};}")
    page.locator("#pipeline-copy-answer").click()
    expect(page.locator("#pipeline-copy-answer-text")).to_be_visible()
    assert expected in page.locator("#pipeline-copy-answer-text").input_value()
    for width in [320, 375, 390, 1280]:
        page.set_viewport_size({"width": width, "height": 850})
        for opened in [False, True]:
            for selector in ["#pipeline-worked-steps", "#pipeline-answer-details", "#pipeline-technical-details"]:
                page.locator(selector).evaluate("(el,open)=>el.open=open", opened)
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1"), (width, opened)
            expect(headline).to_contain_text(expected)
        print(f"{width}px: full long result/copy and open/closed details PASS", flush=True)
    assert not any("umami.is" in u or "cloudflareinsights.com" in u for u, _, _ in requests)
    for url, headers, body in requests:
        text = unquote(url + str(headers) + body)
        assert all(q not in text for q in ["What is 16 + 27?", "What is 16 + 28?", "What is 2^256?", f"What is {2**256} + 1?"])
    result = {"diagnostics": diagnostics, "first_receipt": first, "changed_receipt": second, "long_answer": expected,
              "widths": [320, 375, 390, 1280], "network_requests": len(requests)}
    context.close()
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--evidence", type=Path)
    args = parser.parse_args()
    with site(None) as origin, sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        try:
            result = run(browser, origin)
            if args.evidence:
                args.evidence.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
        finally:
            browser.close()


if __name__ == "__main__":
    main()
