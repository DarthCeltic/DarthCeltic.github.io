"""Three consecutive questions through the real editor and pinned browser worker.

No disclosure manipulation, permission changes, input substitution or parity
harness changes. The normal locator.fill and Check button must keep working.
"""
import argparse
import json
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from fraction_share_browser import site


def run(browser, origin, width, height, evidence=None):
    context = browser.new_context(viewport={"width": width, "height": height})
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(origin + "/mathcase/visitor/#board", wait_until="domcontentloaded")
    question = page.locator("#pipeline-claim")
    results = []
    for text, sentence, verdict, left in [
        ("What is 18 + 24?", "18 + 24 = 42", "ARITHMETIC_TRUE", "42"),
        ("Is 18 + 24 equal to 43?", "False — 18 + 24 = 42, not 43", "ARITHMETIC_FALSE", "42"),
        ("What is 19 + 24?", "19 + 24 = 43", "ARITHMETIC_TRUE", "43"),
    ]:
        # This is the ordinary user/parity route, including question two and three.
        question.fill(text)
        expect(question).to_be_focused()
        page.locator("#pipeline-run").click()
        expect(page.locator("#pipeline-answer-headline")).to_have_text(sentence, timeout=120000)
        expect(page.locator("#pipeline-entry")).to_have_attribute("open", "")
        expect(question).to_be_visible()
        expect(page.locator("#pipeline-run")).to_be_visible()
        state = page.evaluate("window.__MATHCASE_LAST_PIPELINE")
        assert state["nativeReceipt"]["verdict"] == verdict
        assert state["nativeReceipt"]["left"] == left
        assert state["claim"] == text
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
        results.append({"question": text, "sentence": page.locator("#pipeline-answer-headline").inner_text(),
                        "receipt_sha256": state["nativeReceipt"]["receipt_sha256"], "entry_open": True})
    assert len({item["receipt_sha256"] for item in results}) == 3
    diagnostics = page.evaluate("window.MathCasePyodide.diagnostics()")
    assert diagnostics["status"] == "READY" and diagnostics["execution"] == "web-worker"
    assert diagnostics["sourceRevision"] == "cc3756695d1917f23f2cecb5637ed04d67063dad"
    assert not errors, errors
    if evidence:
        page.screenshot(path=str(evidence.parent / f"consecutive-{width}.png"), full_page=True)
    context.close()
    print(f"{width}x{height}: three consecutive real-worker questions, true/false/changed receipts, editor stays open, no overflow/errors PASS", flush=True)
    return {"width": width, "height": height, "diagnostics": diagnostics, "results": results}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--evidence", type=Path)
    args = parser.parse_args()
    with site(None) as origin, sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        try:
            results = [run(browser, origin, width, height, args.evidence) for width, height in [(1280, 900), (375, 812)]]
            if args.evidence:
                args.evidence.write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")
        finally:
            browser.close()


if __name__ == "__main__":
    main()
