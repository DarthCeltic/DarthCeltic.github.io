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


# What the engine pinned at 6a25a3cf answers for the plain forms of three earlier fixtures
# (a derivative equal to 2*x, a tangent line to 0/x at 0, and sqrt(1/2)) and neighbouring
# phrasings. The verdicts are the engine's own start_pipeline output at that revision.
# The three superseded forms must keep declining; a symbolic or computed verdict is
# listed only where the engine really checks that exact question.
PINNED_PHRASINGS = [
    ("What is the derivative of x^2?", "SYMBOLIC_DERIVATIVE_VERIFIED"),
    ("The derivative of x^2 is 2*x", "NOT_INTERPRETED"),
    ("the derivative of x^2 is 2x", "NOT_INTERPRETED"),
    ("Is the derivative of x^2 equal to 2*x?", "NOT_INTERPRETED"),
    ("derivative of x^2 = 2*x", "NOT_INTERPRETED"),
    ("d/dx x^2 = 2*x", "NOT_INTERPRETED"),
    ("Differentiate x^2", "NOT_INTERPRETED"),
    ("What is the derivative of x^2 at x = 3?", "NOT_INTERPRETED"),
    ("What is the derivative of x^3?", "SYMBOLIC_DERIVATIVE_VERIFIED"),
    ("The derivative of x^3 is 3*x^2", "NOT_INTERPRETED"),
    ("What is the tangent line to 0/x at x = 0?", "NOT_INTERPRETED"),
    ("The tangent line to 0/x at x = 0 is y = 0", "NOT_INTERPRETED"),
    ("tangent line of 0/x at 0", "NOT_INTERPRETED"),
    ("What is the tangent line to y = 0/x at x = 0?", "NOT_INTERPRETED"),
    ("What is the derivative of 0/x?", "CALCULUS_TRUE"),
    ("What is the derivative of 1/x at x = 0?", "NOT_INTERPRETED"),
    ("What is the derivative of 0/x at x = 0?", "NOT_INTERPRETED"),
    ("Is sqrt(1/2) = 1/2*sqrt(2)?", "NOT_INTERPRETED"),
    ("sqrt(1/2) = sqrt(2)/2", "NOT_INTERPRETED"),
    ("What is sqrt(1/2)?", "NOT_INTERPRETED"),
    ("What is the square root of 1/2?", "NOT_INTERPRETED"),
    ("Simplify sqrt(1/2)", "NOT_INTERPRETED"),
    ("The square root of 1/2 is sqrt(2)/2", "NOT_INTERPRETED"),
    ("Is the square root of 1/2 equal to 1/2*sqrt(2)?", "NOT_INTERPRETED"),
    ("What is sqrt(8)?", "NOT_INTERPRETED"),
    ("sqrt(8) = 2*sqrt(2)", "NOT_INTERPRETED"),
    ("What is the square root of 3/4?", "NOT_INTERPRETED"),
    ("What is the tangent line to x^2 at x = 1?", "NOT_INTERPRETED"),
    ("What is the tangent line to 1/x at x = 0?", "NOT_INTERPRETED"),
    ("What is the tangent line to x/x at x = 0?", "NOT_INTERPRETED"),
    ("What is the tangent line to 0/x at 0?", "NOT_INTERPRETED"),
    ("What is the tangent line to 0/x at x=0?", "NOT_INTERPRETED"),
    ("What is the derivative of x/x at x = 0?", "NOT_INTERPRETED"),
    ("What is the limit of 0/x as x approaches 0?", "NOT_INTERPRETED"),
    ("What is 1/2 to the power 1/2?", "NOT_INTERPRETED"),
    ("What is (1/2)^(1/2)?", "NOT_INTERPRETED"),
    ("Is (1/2)^(1/2) = sqrt(2)/2?", "NOT_INTERPRETED"),
    ("What is the derivative of sqrt(x)?", "CALCULUS_TRUE"),
    ("What is the derivative of x^2 + 0/x?", "CALCULUS_TRUE"),
]
ANN_AND_BEN = "Ann and Ben walk toward each other from 7 km apart, Ann at 3 km/h and Ben at 4 km/h. When do they meet?"


def run_pinned_board(browser, origin, width, height):
    """Run every phrasing through the board's pinned engine and compare with the engine's own verdicts."""
    context = browser.new_context(viewport={"width": width, "height": height})
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(origin + "/mathcase/visitor/#board", wait_until="networkidle")
    revision = page.evaluate("() => window.MathCasePyodide.diagnostics().sourceRevision")
    assert revision == "6a25a3cf68d01e92833aa21d37d1ffb68032f519", revision
    question = page.locator("#pipeline-claim")
    page.get_by_role("button", name="New question", exact=True).click()

    def ask(text):
        question.fill(text)
        page.locator("#pipeline-run").click()
        page.wait_for_function(
            "(claim) => window.__MATHCASE_LAST_PIPELINE && window.__MATHCASE_LAST_PIPELINE.claim === claim"
            " && !document.querySelector('#pipeline-run').disabled",
            arg=text, timeout=180000)
        return page.evaluate("""() => { const s = window.__MATHCASE_LAST_PIPELINE;
          return { verdict: s.deterministicVerdict, status: s.status, headline: s.answer?.headline || '',
                   revision: s.browserEngine?.source_revision || s.browserEngine?.sourceRevision || '' }; }""")

    ann = ask(ANN_AND_BEN)
    assert ann["verdict"] == "MOTION_COMPUTED" and "1 hour" in ann["headline"], ann
    assert ann["revision"] == revision, ann
    for text, expected in PINNED_PHRASINGS:
        got = ask(text)
        assert got["status"] != "ENGINE_UNAVAILABLE", (text, got)
        assert got["verdict"] == expected, (text, expected, got)
    # The three earlier fixtures' plain forms still decline: no checked verdict in the headline.
    for text in ("The derivative of x^2 is 2*x", "The tangent line to 0/x at x = 0 is y = 0", "sqrt(1/2) = sqrt(2)/2"):
        assert ask(text)["verdict"] == "NOT_INTERPRETED", text
    assert not errors, errors
    context.close()
    print(f"{width}x{height}: pinned engine {revision[:8]}: Ann and Ben answered, {len(PINNED_PHRASINGS)} phrasings match, superseded forms decline PASS")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--origin")
    parser.add_argument("--pinned", action="store_true",
                        help="also run the phrasings through the pinned engine (loads it from the network)")
    args = parser.parse_args()
    # A fresh profile downloads the engine on its first check; allow for that cold start.
    expect.set_options(timeout=30_000)
    with site(args.origin) as origin, sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        for width, height in [(320, 640), (390, 844), (1366, 900)]:
            run(browser, origin, width, height)
        if args.pinned:
            for width, height in [(375, 812), (1280, 900)]:
                run_pinned_board(browser, origin, width, height)
        browser.close()
