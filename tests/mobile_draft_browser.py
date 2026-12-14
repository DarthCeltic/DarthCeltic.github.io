"""Fresh synthetic draft/photo recovery checks; no live service or OCR claim.

The shared request router serves candidate files and blocks outside requests.
These checks do not certify the browser mathematics worker.
"""
import argparse
import base64
import json

from playwright.sync_api import expect, sync_playwright
from question_address_browser import ORIGIN, private_requests, routed_context

DRAFT = "What is 43 + 28?"
EDIT = "What is 43 + 29?"


def open_tools(page):
    page.locator("#export-case").evaluate("el => { for(let p=el.parentElement;p;p=p.parentElement) if(p.tagName==='DETAILS') p.open=true; }")


def run(browser, width):
    context, requests = routed_context(browser, viewport={"width": width, "height": 850})
    page = context.new_page()
    page.goto(ORIGIN + "/mathcase/visitor/#board", wait_until="domcontentloaded")
    page.locator("#new-case").click()
    question = page.locator("#pipeline-claim")
    question.fill(DRAFT)
    page.locator("#keep-case").click()
    expect(page.locator("#draft-save-note")).to_contain_text("Saved on this device")
    question.fill(EDIT)
    expect(page.locator("#pipeline-result")).to_be_hidden()
    page.reload(wait_until="domcontentloaded")
    expect(question).to_have_value(EDIT)
    expect(page.locator("#pipeline-result")).to_be_hidden()
    # Closing and returning reuses only the explicitly kept text.
    page.close()
    page = context.new_page()
    page.goto(ORIGIN + "/mathcase/", wait_until="domcontentloaded")
    expect(page.locator("#home-continue-work")).to_be_visible()
    page.locator("#home-continue-work a").click()
    assert page.url == ORIGIN + "/mathcase/visitor/#continue"
    question = page.locator("#pipeline-claim")
    expect(question).to_have_value(EDIT)
    open_tools(page)
    with page.expect_download() as downloading:
        page.locator("#export-case").click()
    download = downloading.value
    assert download.suggested_filename == "mathcase-question.json"
    packet = json.loads(open(download.path(), encoding="utf-8").read())
    assert packet["draft_question"] == EDIT
    assert not packet.get("pipeline") and not packet.get("checked_draft_question")

    guest, guest_requests = routed_context(browser, viewport={"width": width, "height": 850})
    restored = guest.new_page()
    restored.goto(ORIGIN + "/mathcase/visitor/#board", wait_until="domcontentloaded")
    open_tools(restored)
    # The file input is deliberately located through the existing import action.
    with restored.expect_file_chooser() as chooser:
        restored.locator("#import-case").click()
    chooser.value.set_files({"name": "mathcase-backup.json", "mimeType": "application/json", "buffer": json.dumps(packet).encode()})
    expect(restored.locator("#pipeline-claim")).to_have_value(EDIT)
    expect(restored.locator("#pipeline-result")).to_be_hidden()
    private_requests(guest_requests, EDIT)
    guest.close()

    # A generated picture is an attachment, not a transcription or a checked claim.
    page.locator("#new-case").click()
    question.fill("4 + 9")
    png = page.evaluate("""() => { const c=document.createElement('canvas');c.width=240;c.height=100;
      const x=c.getContext('2d');x.fillStyle='white';x.fillRect(0,0,240,100);x.fillStyle='black';
      x.font='28px sans-serif';x.fillText('4 + 9',20,55);return c.toDataURL('image/png').split(',')[1]; }""")
    page.locator("#question-library-file").set_input_files({"name": "arithmetic.png", "mimeType": "image/png", "buffer": base64.b64decode(png)})
    expect(page.locator("#question-photo")).to_be_visible()
    expect(page.locator("#question-photo-status")).to_contain_text("attached locally")
    expect(page.locator("#question-photo-confirm")).not_to_be_checked()
    page.evaluate("() => {window.__photoChecks=0; window.MathCasePipeline.start=async()=>{window.__photoChecks++;throw new Error('unconfirmed photo');};}")
    page.locator("#pipeline-run").click()
    expect(page.locator("#pipeline-status")).to_contain_text("confirm")
    assert page.evaluate("window.__photoChecks") == 0
    if page.locator("#keep-case").is_visible():
        page.locator("#keep-case").click()
    expect(page.locator("#draft-save-note")).to_contain_text("Saved on this device")
    assert not page.evaluate("Object.values(localStorage).some(v=>v.includes('data:image/')||v.includes('blob:https:'))")
    for text in ["4 - 9", "4^2 + 9", "x_2 + 9", "4/9 + 1/9"]:
        question.fill(text)
        expect(question).to_be_focused()
        expect(page.locator("#question-photo-confirm")).not_to_be_checked()
    page.locator("#question-library-file").dispatch_event("cancel")
    expect(question).to_have_value("4/9 + 1/9")
    page.locator("#question-photo-remove").click()
    expect(page.locator("#question-photo")).to_be_hidden()
    expect(question).to_have_value("4/9 + 1/9")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    private_requests(requests, EDIT)
    context.close()
    for mode in ("denied", "silent"):
        context, requests = routed_context(browser, viewport={"width": width, "height": 850})
        page = context.new_page()
        page.goto(ORIGIN + "/mathcase/visitor/#board", wait_until="domcontentloaded")
        page.locator("#new-case").click()
        page.locator("#pipeline-claim").fill(EDIT)
        page.evaluate("mode => {Storage.prototype.setItem = mode==='denied' ? function(){throw new Error('denied')} : function(){};}", mode)
        page.locator("#keep-case").click()
        expect(page.locator("#draft-save-note")).to_contain_text("save failed")
        expect(page.locator("#pipeline-claim")).to_have_value(EDIT)
        private_requests(requests, EDIT)
        context.close()
    print(f"{width}px: opt-in latest draft, close/return, backup/fresh import, local photo and corrected text PASS")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--widths", default="320,375,390,1280")
    args = parser.parse_args()
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        try:
            for width in map(int, args.widths.split(",")):
                run(browser, width)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
