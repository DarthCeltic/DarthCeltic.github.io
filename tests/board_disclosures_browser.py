"""Exercise the responsive board panels and embedded editor lifecycle in Chrome."""

import argparse
import re

from playwright.sync_api import expect, sync_playwright

from fraction_share_browser import site


def toggle(panel, key="Enter"):
    summary = panel.locator(":scope > summary")
    summary.focus()
    summary.press(key)


def exercise_editor(page, panel_id, opener, close_button):
    panel = page.locator(panel_id)
    opener.click()
    frame = panel.locator("iframe")
    expect(frame).to_be_visible()
    expect(frame).to_have_attribute("src", re.compile(r"^https://live\.lean-lang\.org/#code="))
    expect(panel.locator(":scope > summary")).to_be_focused()
    frame.evaluate("node => node.dataset.testIdentity = 'original'")
    toggle(panel)
    expect(frame).to_be_hidden()
    toggle(panel, "Space")
    expect(frame).to_be_visible()
    expect(frame).to_have_attribute("data-test-identity", "original")
    toggle(panel)
    opener.click()
    expect(frame).to_have_attribute("data-test-identity", "original")
    panel.get_by_role("button", name=close_button, exact=True).click()
    expect(frame).to_have_count(0)
    expect(opener).to_be_focused()


def run(browser, origin, width, height):
    ctx = browser.new_context(viewport={"width": width, "height": height})
    # This checks the board around the hosted editor without running a third-party compiler.
    ctx.route("https://live.lean-lang.org/**", lambda route: route.fulfill(body=""))
    page = ctx.new_page()
    page.goto(origin + "/mathcase/visitor/")
    question = page.locator("#pipeline-claim")
    question.fill("What is 2 + 2?")
    question.press("Control+Enter")
    expect(page.locator("#pipeline-answer-headline")).to_contain_text("4")
    folds = page.locator(".pipeline-columns > details")
    expect(folds).to_have_count(3)
    expect(page.locator("#pipeline-technical-details #pipeline-lean-details")).to_have_count(1)
    expect(page.locator(".pipeline-columns > [open]")).to_have_count(0)
    first, second = folds.evaluate_all("""panels => panels.slice(0, 2).map(panel => {
        const {x, y} = panel.getBoundingClientRect();
        return {x, y};
    })""")
    if width <= 640:
        assert first["x"] == second["x"] and first["y"] < second["y"]
    else:
        assert first["y"] == second["y"] and first["x"] < second["x"]
    for panel in folds.all():
        assert panel.locator(":scope > summary").bounding_box()["height"] >= 44
        toggle(panel)
        expect(panel).to_have_js_property("open", True)
        assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
        toggle(panel, "Space")
    expect(page.locator("iframe")).to_have_count(0)
    exercise_editor(page, "#pipeline-lean-frame", page.locator("#pipeline-answer-check"), "Close")
    toggle(page.locator("#proof-tools"))
    exercise_editor(page, "#live-panel", page.locator("#run-lean"), "Close editor")
    page.locator("details.board-proof-workspace").evaluate("node => node.open = true")
    page.locator("#working-notes").fill("Keep this note when folding the board.")
    page.reload()
    expect(question).to_have_value("What is 2 + 2?")
    expect(page.locator("#working-notes")).to_have_value("Keep this note when folding the board.")
    ctx.close()
    print(f"{width}x{height}: panel layout, keyboard controls, editor continuity, saved note PASS")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--origin")
    with site(parser.parse_args().origin) as origin, sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        for width, height in [(360, 800), (390, 844), (1366, 900)]:
            run(browser, origin, width, height)
        browser.close()
