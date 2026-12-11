"""Check that phone typing and editing keep focus until the visitor asks for a result."""

import argparse

from playwright.sync_api import expect, sync_playwright

from fraction_share_browser import site


def run(browser, origin, width, height):
    mobile = width < 600
    context = browser.new_context(
        viewport={"width": width, "height": height}, is_mobile=mobile, has_touch=mobile
    )
    page = context.new_page()
    page.goto(origin + "/mathcase/visitor/#board", wait_until="networkidle")
    question = page.locator("#pipeline-claim")
    new_claim = page.get_by_role("button", name="New question", exact=True)
    new_claim.tap() if mobile else new_claim.click()
    expect(question).to_be_focused()
    if mobile:
        assert question.bounding_box()["height"] >= 100
    page.clock.install()
    page.keyboard.type("What is 20 +")
    case_count = page.locator("#cases button[data-case-id]").count()
    scroll = page.evaluate("window.scrollY")
    # Pause longer than the former 1.4-second submission timer.
    page.clock.fast_forward(2500)
    expect(question).to_be_focused()
    expect(page.locator("#pipeline-result")).to_be_hidden()
    assert page.evaluate("window.scrollY") == scroll
    assert page.locator("#cases button[data-case-id]").count() == case_count
    page.keyboard.type(" 2?")
    page.keyboard.press("ArrowLeft")
    page.keyboard.press("ArrowLeft")
    caret = question.evaluate("el => el.selectionStart")
    page.clock.fast_forward(2500)
    expect(question).to_be_focused()
    assert question.evaluate("el => el.selectionStart") == caret
    page.keyboard.press("Delete")
    page.keyboard.type("4")
    page.keyboard.press("End")
    page.keyboard.press("Enter")
    expect(question).to_have_value("What is 20 + 4?\n")
    expect(page.locator("#pipeline-result")).to_be_hidden()
    question.dispatch_event(
        "keydown", {"key": "Enter", "ctrlKey": True, "isComposing": True}
    )
    page.clock.fast_forward(2500)
    expect(question).to_be_focused()
    expect(page.locator("#pipeline-result")).to_be_hidden()
    check = page.locator("#pipeline-run")
    check.tap() if mobile else check.click()
    headline = page.locator("#pipeline-answer-headline")
    expect(headline).to_have_text("20 + 4 = 24")
    expect(headline).to_be_focused()
    # Editing a checked question must immediately disassociate the old answer.
    question.fill("What is 2 + 2?")
    page.clock.fast_forward(2500)
    expect(question).to_be_focused()
    expect(page.locator("#pipeline-result")).to_be_hidden()
    page.keyboard.press("Control+Enter")
    expect(headline).to_have_text("2 + 2 = 4")
    question.fill("What is 3 + 2?")
    page.keyboard.press("Meta+Enter")
    expect(headline).to_have_text("3 + 2 = 5")
    context.close()
    print(f"{width}x{height}: pause, caret, continued edits, newline, button, Ctrl/Command+Enter PASS")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--origin")
    with site(parser.parse_args().origin) as origin, sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        for width, height in [(320, 640), (390, 844), (1366, 900)]:
            run(browser, origin, width, height)
        browser.close()
