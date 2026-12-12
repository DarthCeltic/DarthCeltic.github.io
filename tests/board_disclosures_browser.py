"""Exercise the responsive board panels and embedded editor lifecycle in Chrome."""

import argparse
import re
from pathlib import Path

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
    assert opener.page.evaluate("document.documentElement.scrollWidth <= innerWidth"), "open editor must fit the viewport"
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


def run(browser, origin, width, height, evidence_dir=None):
    ctx = browser.new_context(viewport={"width": width, "height": height})
    # This checks the board around the hosted editor without running a third-party compiler.
    ctx.route("https://live.lean-lang.org/**", lambda route: route.fulfill(body=""))
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda message: errors.append(message.text) if message.type == "error" else None)
    dialog_mode = {"accept": True}
    page.on("dialog", lambda dialog: dialog.accept() if dialog_mode["accept"] else dialog.dismiss())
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
    page.locator("details.board-proof-workspace").evaluate("node => node.open = true")
    page.locator("#proof-tools").evaluate("node => node.open = true")
    saved_source = "theorem my_preserved_proof : True := by trivial\n-- saved visitor edit\n"
    saved_fields = {"lean": saved_source, "formal-target": "True", "theorem-name": "my_preserved_proof"}
    for field, value in saved_fields.items():
        page.locator("#" + field).evaluate("node => { for (let p = node.parentElement; p; p = p.parentElement) if (p.tagName === 'DETAILS') p.open = true; }")
        page.locator("#" + field).fill(value)

    def assert_draft():
        for field, value in saved_fields.items():
            expect(page.locator("#" + field)).to_have_value(value)
        assert page.locator("iframe").count() <= 1

    exercise_editor(page, "#live-panel", page.locator("#pipeline-answer-check"), "Close editor")
    assert_draft()
    exercise_editor(page, "#live-panel", page.locator("#run-lean"), "Close editor")
    assert_draft()
    page.locator("#pipeline-answer-check").click()
    expect(page.locator("#lean-editor-source")).to_have_value("generated")
    page.locator("#run-lean").click()
    expect(page.locator("#lean-editor-source")).to_have_value("draft")
    assert_draft()
    saved_fields["lean"] += "-- another saved edit\n"
    page.locator("#lean").fill(saved_fields["lean"])
    expect(page.locator("#live-connection-status")).to_contain_text("board has changed")
    assert_draft()
    # Cancelled replacement keeps the same external frame and every saved field.
    dialog_mode["accept"] = False
    page.locator("#lean-editor-source").select_option("generated")
    expect(page.locator("#lean-editor-source")).to_have_value("draft")
    dialog_mode["accept"] = True
    page.locator("#lean-editor-source").select_option("generated")
    assert_draft()
    page.locator("#close-lean").click()
    assert_draft()
    page.locator("#working-notes").fill("Keep this note when folding the board.")
    page.reload()
    expect(question).to_have_value("What is 2 + 2?")
    expect(page.locator("#working-notes")).to_have_value("Keep this note when folding the board.")
    assert_draft()
    expect(page.locator("iframe")).to_have_count(0)
    page.locator("#proof-tools").evaluate("node => node.open = true")
    page.locator("#run-lean").click()
    saved_id = page.evaluate("localStorage.getItem('mathcase.visitor.v1.selection')")
    page.locator("#new-case").click()
    expect(page.locator("#live-connection-status")).to_contain_text("board has changed")
    expect(page.locator("iframe")).to_have_count(1)
    old = page.evaluate("id => JSON.parse(localStorage.getItem('mathcase.visitor.v1.case.' + id))", saved_id)
    assert (old["source"], old["formalTarget"], old["theoremName"]) == (
        saved_fields["lean"], saved_fields["formal-target"], saved_fields["theorem-name"])
    if evidence_dir:
        evidence_dir.mkdir(parents=True, exist_ok=True)
        page.locator("#live-panel").scroll_into_view_if_needed()
        page.screenshot(path=str(evidence_dir / f"lean-editor-{width}.png"), full_page=True)
    assert not errors, errors
    ctx.close()
    print(f"{width}x{height}: panels, keyboard, one editor, saved source/target/name across both opens/switch/close/reload, zero exceptions PASS")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--origin")
    parser.add_argument("--evidence-dir", type=Path)
    args = parser.parse_args()
    with site(args.origin) as origin, sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        for width, height in [(320, 700), (390, 844), (1366, 900)]:
            run(browser, origin, width, height, args.evidence_dir)
        browser.close()
