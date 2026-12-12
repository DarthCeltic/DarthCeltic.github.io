"""The board's saved-questions list: grouped by classification, newest first, honest about older answers."""

import argparse
import json
import re
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from fraction_share_browser import site

REVISION = "3f5e22eab8eb6b5e89745dcdf5f3bcf527c89af7"
PREFIX = "mathcase.visitor.v1.case."


def entry(number, title, statement, category, saved, revision=REVISION, verdict="NATIVE_CHECKED", receipt=True):
    run = {
        "claim": statement, "ranInThisBrowser": True, "problemCategory": category, "deterministicVerdict": verdict, "formalTarget": "",
        "browserEngine": {"source_revision": revision} if revision else {}, "checkedBy": "exact", "status": "DONE",
        "answer": {"headline": "The answer is 4", "rows": [["Answer", "4"]]},
    }
    if receipt:
        run["nativeReceipt"] = {"evidence": {"rests_on": "exact computation"}, "checker": "exact"}
    item = {"id": f"q{number}", "title": title, "titleLocked": False, "statement": statement, "notes": "",
            "formalTarget": "", "theoremName": "", "source": "", "filename": "", "receipt": None, "pipeline": run}
    if saved:
        item["savedAt"] = saved
    return item


ENTRIES = [
    entry(1, "What is 2 + 2?", "What is 2 + 2?", "arithmetic", "2026-12-10T12:00:00Z"),
    entry(2, "What is 12 x 12?", "What is 12 x 12?", "arithmetic", "2026-12-10T13:00:00Z"),
    entry(3, "Is 91 prime?", "Is 91 prime?", "everyday exact mathematics", "2026-12-09T12:00:00Z"),
    entry(4, "A train question", "When does the second train catch up?", "unmatched question", "2026-12-08T12:00:00Z",
          verdict="NOT_INTERPRETED", receipt=False),
    entry(5, "What is 7 + 5?", "What is 7 + 5?", "arithmetic", "2026-12-02T12:00:00Z", revision="0ld"),
    entry(6, "What is 9 + 9?", "What is 9 + 9?", "arithmetic", None, revision=None),
    {"id": "q7", "title": "My own claim", "titleLocked": True, "statement": "Every even number above 2 is a sum of two primes.",
     "notes": "", "formalTarget": "", "theoremName": "", "source": "", "filename": "", "receipt": None,
     "savedAt": "2026-12-10T08:00:00Z"},
]
SEED = "() => {" + "".join(
    f"localStorage.setItem({json.dumps(PREFIX + item['id'])}, {json.dumps(json.dumps(item))});" for item in ENTRIES
) + "localStorage.setItem('mathcase.visitor.v1.selection', 'q2'); }"


def open_board(browser, origin, width, height, seeded=True):
    context = browser.new_context(viewport={"width": width, "height": height})
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(origin + "/mathcase/visitor/#board", wait_until="networkidle")
    if seeded:
        page.evaluate(SEED)
        page.reload(wait_until="networkidle")
    return context, page, errors


def desktop(browser, origin):
    context, page, errors = open_board(browser, origin, 1280, 900)
    heads = page.locator(".case-group-head")
    # Groups carry a count; "My claims" comes last; only the group holding the current entry is open.
    expect(heads).to_have_text(["Arithmetic (4)", "Everyday exact mathematics (1)", "Not checkable yet (1)", "My claims (1)"])
    expect(heads.nth(0)).to_have_attribute("aria-expanded", "true")
    for index in (1, 2, 3):
        expect(heads.nth(index)).to_have_attribute("aria-expanded", "false")
    expect(page.locator("#case-group-list-1")).to_be_hidden()
    # Newest first; an entry saved before dates were kept comes last.
    expect(page.locator("#case-group-list-0 .case-name")).to_have_text(
        ["What is 12 x 12?", "What is 2 + 2?", "What is 7 + 5?", "What is 9 + 9?"])
    expect(page.locator("#case-group-list-0 .case-date")).to_have_text(["Dec 10, 2026", "Dec 10, 2026", "Dec 2, 2026"])
    expect(page.locator(".case-link[aria-current='true']")).to_have_count(1)
    expect(page.locator("#case-group-list-0 .case-chip")).to_have_text(["answered", "answered", "not rechecked", "not rechecked"])
    # The earlier-version label is visible, never a live answer chip.
    expect(page.locator("#case-group-list-0 .case-earlier")).to_have_text(
        ["Saved on Dec 2, 2026 by an earlier version; not rechecked", "Saved by an earlier version; not rechecked"])
    # Open the other groups: the chip follows the same state as the state card.
    for index in (1, 2, 3):
        heads.nth(index).click()
        expect(page.locator("#cases .case-group-head").nth(index)).to_have_attribute("aria-expanded", "true")
    expect(page.locator("#case-group-list-1 .case-chip")).to_have_text(["answered"])
    expect(page.locator("#case-group-list-2 .case-chip")).to_have_text(["declined"])
    expect(page.locator("#case-group-list-3 .case-chip")).to_have_text(["draft"])
    heads.nth(1).click()
    expect(page.locator("#cases .case-group-head").nth(1)).to_have_attribute("aria-expanded", "false")
    # An older answer opens under an honest heading, not under "Answer".
    page.locator("button[data-case-id='q5']").click()
    expect(page.locator("#pipeline-answer-label")).to_have_text("Earlier answer, not rechecked")
    expect(page.locator("#pipeline-earlier-note")).to_contain_text("Saved on Dec 2, 2026 by an earlier version; not rechecked")
    page.locator("button[data-case-id='q1']").click()
    expect(page.locator("#pipeline-answer-label")).to_have_text("Answer")
    expect(page.locator("#pipeline-earlier-note")).to_be_hidden()
    expect(page.locator("#cases-toggle")).to_be_hidden()
    # Remove asks first, and removes only that entry.
    count = page.locator("button[data-case-id]").count()
    page.once("dialog", lambda dialog: (None if "cannot be undone" in dialog.message else (_ for _ in ()).throw(AssertionError(dialog.message))) or dialog.dismiss())
    page.locator("button[data-remove-id='q6']").click(force=True)
    assert page.locator("button[data-case-id]").count() == count
    page.once("dialog", lambda dialog: dialog.accept())
    page.locator("button[data-remove-id='q6']").click(force=True)
    assert page.locator("button[data-case-id]").count() == count - 1
    assert page.evaluate(f"localStorage.getItem({json.dumps(PREFIX + 'q6')})") is None
    expect(page.locator(".case-group-head").first).to_have_text("Arithmetic (3)")
    # Clear this board says what it does, and leaves no saved question behind.
    messages = []
    page.once("dialog", lambda dialog: (messages.append(dialog.message), dialog.dismiss()))
    page.locator("#cases-clear").click()
    assert "cannot be undone" in messages[0] and "this browser" in messages[0]
    assert page.locator("button[data-case-id]").count() == count - 1
    page.once("dialog", lambda dialog: dialog.accept())
    page.locator("#cases-clear").click()
    expect(page.locator("button[data-case-id]")).to_have_count(0)
    expect(page.locator(".cases-empty")).to_be_visible()
    stored = page.evaluate(f"Object.keys(localStorage).filter(key => key.startsWith({json.dumps(PREFIX)})).length")
    assert stored == 1, stored  # only the starter example the board keeps open
    assert not errors, errors
    context.close()


def fresh_board(browser, origin):
    context, page, errors = open_board(browser, origin, 1280, 900, seeded=False)
    # The starter example the board opens with is not listed as a saved question.
    expect(page.locator("button[data-case-id]")).to_have_count(0)
    expect(page.locator("#cases-clear")).to_have_count(0)
    assert not errors, errors
    context.close()


def three_checked_questions(browser, origin):
    context, page, errors = open_board(browser, origin, 1280, 900, seeded=False)
    questions = [
        ("Is 91 prime?", "91 is not prime"),
        ("A train travels 60 miles in 1.5 hours. What is its average speed?", None),
        ("What is 1/2 + 1/3?", "5/6"),
    ]
    for index, (question, answer) in enumerate(questions, start=1):
        page.locator("#pipeline-claim").fill(question)
        page.locator("#pipeline-run").click()
        if answer:
            expect(page.locator("#pipeline-answer-headline")).to_contain_text(answer)
        else:
            expect(page.locator("#pipeline-answer-headline")).not_to_be_empty()
        expect(page.locator("#cases-toggle")).to_have_text(f"My questions ({index})")
    excerpts = page.locator(".case-link .case-excerpt")
    expect(excerpts).to_have_count(3)
    assert set(excerpts.all_text_contents()) == {question for question, _ in questions}
    card = page.locator(".pipeline-answer")
    expect(card).not_to_contain_text(re.compile(r"\b[a-z]+-[a-z-]+\b"))
    assert not errors, errors
    context.close()


def phone(browser, origin):
    context, page, errors = open_board(browser, origin, 375, 812)
    toggle = page.locator("#cases-toggle")
    expect(toggle).to_be_visible()
    expect(toggle).to_have_text("My questions (7)")
    expect(toggle).to_have_attribute("aria-expanded", "false")
    expect(page.locator("#cases")).to_be_hidden()
    # The drawer sits above the board and opens on request.
    assert toggle.bounding_box()["y"] < page.locator("#board-title").bounding_box()["y"]
    toggle.click()
    expect(toggle).to_have_attribute("aria-expanded", "true")
    expect(page.locator("#cases")).to_be_visible()
    expect(page.locator(".case-group-head").first).to_have_attribute("aria-expanded", "true")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    for button in page.locator(".case-group-head, .case-link").all()[:3]:
        assert button.bounding_box()["height"] >= 40
    toggle.click()
    expect(page.locator("#cases")).to_be_hidden()
    assert not errors, errors
    context.close()


ACTIVE_CHIP = ".case-link[aria-current='true'] .case-chip"


def computed_families(browser, origin):
    """Every kind of question the board answers by computation shows the "answered" badge."""
    coverage = json.loads((Path(__file__).resolve().parents[1] / "mathcase" / "coverage-map.json").read_text(encoding="utf-8"))
    questions = [(entry["kind"], entry["examples"][0]) for entry in coverage["data"]["entries"]
                 if entry["state"] == "answers" and entry.get("examples")]
    assert len(questions) >= 14, questions
    assert any(kind == "two-traveler motion" for kind, _ in questions)
    context, page, errors = open_board(browser, origin, 1280, 900, seeded=False)
    for kind, question in questions:
        page.get_by_role("button", name="New question", exact=True).click()
        page.locator("#pipeline-claim").fill(question)
        page.locator("#pipeline-run").click()
        expect(page.locator("#pipeline-answer-headline")).not_to_be_empty(timeout=120_000)
        page.wait_for_function("(q) => window.__MATHCASE_LAST_PIPELINE && window.__MATHCASE_LAST_PIPELINE.claim === q", arg=question)
        expect(page.locator(ACTIVE_CHIP), kind).to_have_text("answered")
    assert not errors, errors
    context.close()
    print(f"computed families: {len(questions)} kinds all show answered PASS")


def stored_unrun(claim, number, shape):
    """A stored question this browser's engine did not run: a link, a file or an older save."""
    run = {"claim": claim, "status": "DONE", "deterministicVerdict": "NATIVE_CHECKED", "formalTarget": "",
           "answer": {"headline": "FORGED: True", "rows": []}, "nativeReceipt": {"checker": "exact"}, "events": [{"type": "start"}]}
    if shape == "link":
        run["events"] = [{"type": "shared_link_opened", "iteration": 0}]
    return {"id": f"u{number}", "title": claim, "titleLocked": True, "statement": claim, "notes": "", "formalTarget": "",
            "theoremName": "", "source": "", "filename": "", "receipt": None, "pipeline": run,
            "savedAt": f"2026-12-1{number}T08:00:00Z"}


def not_checked_badges(browser, origin, live):
    """An unrun saved question reads "not checked" in the list, and the badge follows the result after "Check it now"."""
    items = [stored_unrun("Is 91 prime?", 1, "saved"), stored_unrun("What is 12 squared?", 2, "link")]
    seed = "() => {" + "".join(f"localStorage.setItem({json.dumps(PREFIX + i['id'])}, {json.dumps(json.dumps(i))});" for i in items) +         "localStorage.setItem('mathcase.visitor.v1.selection', 'u1'); }"
    for width, height in ([(1280, 900), (375, 812)]):
        context = browser.new_context(viewport={"width": width, "height": height})
        if not live:
            context.route("**/cdn.jsdelivr.net/**", lambda route: route.abort())
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(origin + "/mathcase/visitor/#board", wait_until="networkidle")
        page.evaluate(seed)
        page.reload(wait_until="networkidle")
        if width < 600:
            page.locator("#cases-toggle").click()
        for group in page.locator(".case-group-head").all():
            if group.get_attribute("aria-expanded") != "true":
                group.click()
        chips = page.locator(".case-chip")
        expect(chips).to_have_text(["not checked", "not checked"])
        expect(page.locator("#pipeline-answer-headline")).to_have_text("Saved question, not checked yet")
        if live:
            page.locator("#pipeline-recheck-button").scroll_into_view_if_needed()
            page.locator("#pipeline-recheck-button").click()
            expect(page.locator("#pipeline-recheck")).to_be_hidden(timeout=150_000)
            expect(page.locator(".case-link[data-case-id='u1'] .case-chip")).to_have_text("answered")
            expect(page.locator(".case-link[data-case-id='u2'] .case-chip")).to_have_text("not checked")
        assert not errors, errors
        context.close()
    print("not-checked badges (" + ("follows Check it now" if live else "engine blocked") + ") PASS")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--origin")
    # A fresh profile downloads the engine on its first check; allow for that cold start.
    expect.set_options(timeout=30_000)
    with site(parser.parse_args().origin) as origin, sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        fresh_board(browser, origin)
        three_checked_questions(browser, origin)
        computed_families(browser, origin)
        not_checked_badges(browser, origin, live=False)
        not_checked_badges(browser, origin, live=True)
        desktop(browser, origin)
        phone(browser, origin)
        print("board sidebar: groups, order, chips, earlier-version label, remove, clear, phone drawer PASS")
