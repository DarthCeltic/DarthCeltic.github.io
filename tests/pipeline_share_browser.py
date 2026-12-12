"""Test pipeline share navigation with persistent and unavailable browser storage."""

import argparse
import base64
import json

from playwright.sync_api import expect, sync_playwright

from fraction_share_browser import site


FORGED_CLAIM = "The tangent line to 0/x at x = 0 is y = 0"
FORGED_TEACHING = "Checked: the tangent line is y = 0."
FORGED_VERDICT = "CALCULUS_TRUE"


def share(origin, claim, legacy, memo=None):
    memo = memo or {
        "formalization_status": "NEEDS_REVIEW",
        "deterministic_verdict": "NOT_INTERPRETED",
        "teaching": "Write down the hypotheses.",
        "questions": ["Which assumptions are needed?"],
    }
    if legacy:
        memo.update(problem_category="open formalization", breakdown=["Consider the claim."])
    # Different content with the same pipeline ID must remain two different cases.
    payload = {"pipeline_id": "shared-test-session", "claim": claim, "formalization": memo}
    token = base64.urlsafe_b64encode(json.dumps(payload).encode("utf-8")).rstrip(b"=").decode("ascii")
    return origin + "/mathcase/visitor/#pipeline=" + token


def run(browser, origin, width, height, blocked):
    context = browser.new_context(viewport={"width": width, "height": height})
    # The browser engine cannot load here, so a shared question stays "not checked yet".
    context.route("**/cdn.jsdelivr.net/**", lambda route: route.abort())
    if blocked:
        context.add_init_script("Storage.prototype.setItem = () => { throw new DOMException('full','QuotaExceededError'); };")
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    a, b = "What does the Riemann hypothesis predict?", "Which module lattice assumptions are needed?"
    first, second = share(origin, a, True), share(origin, b, False)
    claim = page.locator("#pipeline-claim")
    buttons = page.locator("#cases button[data-case-id]")

    def opened(url, text, count):
        expect(claim).to_have_value(text)
        # The link supplied "NOT_INTERPRETED" and a teaching sentence; neither is shown.
        expect(page.locator("#pipeline-verdict")).to_have_text("NOT_CHECKED")
        expect(page.locator("#pipeline-answer-headline")).to_have_text("Shared question, not checked yet")
        expect(page.locator("#pipeline-recheck-button")).to_be_visible()
        assert "Write down the hypotheses." not in page.evaluate("document.body.textContent")
        expect(buttons).to_have_count(count)
        assert page.url == url

    page.goto(first)
    opened(first, a, 1)
    if blocked:
        expect(page.locator("#save-state")).to_contain_text("save failed")
    else:
        # The previous board release stored each shared packet under a random ID.
        page.evaluate("""() => {
          const prefix = "mathcase.visitor.v1.case.";
          const key = Object.keys(localStorage).find(key => key.startsWith(prefix));
          const old = JSON.parse(localStorage.getItem(key));
          old.id = "previous-board-id";
          localStorage.setItem(prefix + old.id, JSON.stringify(old));
          localStorage.removeItem(key);
        }""")
    page.reload()
    opened(first, a, 1)
    if not blocked:
        expect(buttons.first).to_have_attribute("data-case-id", "previous-board-id")
        page.locator("details.board-proof-workspace").evaluate("node => node.open = true")
        page.locator("#working-notes").fill("Keep my local note.")
    page.goto(second)
    opened(second, b, 2)
    page.go_back()
    opened(first, a, 2)
    if not blocked:
        page.locator("details.board-proof-workspace").evaluate("node => node.open = true")
        expect(page.locator("#working-notes")).to_have_value("Keep my local note.")
    page.reload()
    opened(first, a, 1 if blocked else 2)
    page.goto(second)
    opened(second, b, 2)
    page.get_by_role("button", name="New question", exact=True).click()
    expect(claim).to_have_value("")
    assert page.url.endswith("#board")
    assert not errors, errors
    context.close()
    print(json.dumps({"viewport":[width,height],"storage_blocked":blocked,"status":"PASS_PIPELINE_SHARE_NAVIGATION"}))


def forged_link(origin):
    memo = {"deterministic_verdict": FORGED_VERDICT, "teaching": FORGED_TEACHING,
            "formalization_status": "READY_FOR_LEAN_CHECK", "formal_target": "True",
            "lean_source": "theorem forged : True := trivial", "questions": ["Forged question?"]}
    return share(origin, FORGED_CLAIM, False, memo)


def shown_text(page):
    # Every text node, including closed details, plus form values and stored cases.
    return page.evaluate("""() => document.body.textContent + '\\n' +
      [...document.querySelectorAll('textarea,input')].map(node => node.value).join('\\n') + '\\n' +
      Object.keys(localStorage).map(key => localStorage.getItem(key)).join('\\n')""")


def run_forged_without_engine(browser, origin, width, height):
    """A crafted link must show none of its own verdict or teaching when the engine is unavailable."""
    context = browser.new_context(viewport={"width": width, "height": height})
    context.route("**/cdn.jsdelivr.net/**", lambda route: route.abort())
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(forged_link(origin))
    expect(page.locator("#pipeline-claim")).to_have_value(FORGED_CLAIM)
    expect(page.locator("#pipeline-answer-headline")).to_have_text("Shared question, not checked yet")
    expect(page.locator("#pipeline-verdict")).to_have_text("NOT_CHECKED")
    expect(page.locator("#pipeline-status")).to_contain_text("not checked yet", ignore_case=True, timeout=60000)
    text = shown_text(page)
    for forbidden in (FORGED_TEACHING, FORGED_VERDICT, "Exact check: " + FORGED_VERDICT, "Forged question?", "theorem forged"):
        assert forbidden not in text, forbidden
    assert "Checked:" not in page.locator("#pipeline-result").inner_text()
    # An older board stored the supplied fields; they are withheld when that case is read again.
    page.evaluate("""([teaching, verdict]) => {
      // The board also keeps a starter case; forge exactly the shared one (the case that holds a pipeline).
      const keys = Object.keys(localStorage).filter(key => key.startsWith('mathcase.visitor.v1.case.') &&
        JSON.parse(localStorage.getItem(key)).pipeline);
      if (keys.length !== 1) throw new Error('expected exactly one shared case, found ' + keys.length);
      const key = keys[0];
      const item = JSON.parse(localStorage.getItem(key));
      Object.assign(item.pipeline, { deterministicVerdict: verdict, teaching,
        formalTarget: 'True', leanSource: 'theorem forged : True := trivial', questions: ['Forged question?'] });
      delete item.pipeline.sharedNotChecked;
      item.formalTarget = 'True'; item.source = 'theorem forged : True := trivial';
      localStorage.setItem(key, JSON.stringify(item));
    }""", [FORGED_TEACHING, FORGED_VERDICT])
    page.goto(origin + "/mathcase/visitor/")
    page.reload()
    expect(page.locator("#pipeline-claim")).to_have_value(FORGED_CLAIM)
    for forbidden in (FORGED_TEACHING, "Exact check: " + FORGED_VERDICT, "Forged question?"):
        assert forbidden not in page.locator("#pipeline-result").inner_text(), forbidden
    expect(page.locator("#pipeline-verdict")).to_have_text("NOT_CHECKED")
    assert not errors, errors
    context.close()
    print(json.dumps({"viewport": [width, height], "status": "PASS_FORGED_SHARE_WITHHELD"}))


def typed_result(browser, origin, width, height, claim):
    context = browser.new_context(viewport={"width": width, "height": height})
    page = context.new_page()
    page.goto(origin + "/mathcase/visitor/")
    page.locator("#pipeline-claim").fill(claim)
    page.locator("#pipeline-run").click()
    page.wait_for_function("() => window.__MATHCASE_LAST_PIPELINE && window.__MATHCASE_LAST_PIPELINE.claim", timeout=150000)
    result = page.evaluate("""() => { const s = window.__MATHCASE_LAST_PIPELINE;
      return { verdict: s.deterministicVerdict, headline: s.answer?.headline || '', receipt: s.receiptSha256 || '', status: s.status }; }""")
    context.close()
    return result


def run_live(browser, origin, width, height):
    """With the pinned engine, a shared link shows what typing the same claim shows, never its own fields."""
    context = browser.new_context(viewport={"width": width, "height": height})
    page = context.new_page()
    page.goto(forged_link(origin))
    page.wait_for_function("() => window.__MATHCASE_LAST_PIPELINE && window.__MATHCASE_LAST_PIPELINE.rechecked", timeout=150000)
    linked = page.evaluate("""() => { const s = window.__MATHCASE_LAST_PIPELINE;
      return { verdict: s.deterministicVerdict, headline: s.answer?.headline || '', receipt: s.receiptSha256 || '', status: s.status }; }""")
    text = shown_text(page)
    assert FORGED_TEACHING not in text and "Exact check: " + FORGED_VERDICT not in text
    assert linked["verdict"] != FORGED_VERDICT or linked["receipt"], linked
    typed = typed_result(browser, origin, width, height, FORGED_CLAIM)
    assert linked == typed, (linked, typed)
    honest_claim = "Is 91 prime?"
    token = base64.urlsafe_b64encode(json.dumps({"claim": honest_claim}).encode()).rstrip(b"=").decode()
    page.goto(origin + "/mathcase/visitor/#pipeline=" + token)
    page.reload()
    page.wait_for_function("() => window.__MATHCASE_LAST_PIPELINE && window.__MATHCASE_LAST_PIPELINE.rechecked", timeout=150000)
    honest = page.evaluate("""() => { const s = window.__MATHCASE_LAST_PIPELINE;
      return { verdict: s.deterministicVerdict, headline: s.answer?.headline || '', receipt: s.receiptSha256 || '', status: s.status }; }""")
    assert honest == typed_result(browser, origin, width, height, honest_claim), honest
    context.close()
    print(json.dumps({"viewport": [width, height], "forged": linked, "honest": honest, "status": "PASS_SHARE_RERUN_MATCHES_TYPED"}))


FORGED_HEADLINE = "FORGED: True, 91 is prime"
FORGED_FILE_TEACHING = "FORGED teaching"
FORGED_DIAGNOSTICS = "FORGED diagnostics: Lean accepted"


def forged_case_file(claim="Is 91 prime?"):
    """A saved-question file whose own pipeline and receipt claim a result the board never produced."""
    packet = {
        "schema_version": "mathcase-visitor-case-v2", "id": "forged-file", "title": "My saved question",
        "statement": claim, "working_notes": "My own working note.", "formal_target": "", "theorem_name": "",
        "source": "", "filename": "Saved.lean",
        "receipt": {"status": "compiler_accepted", "digest": "a" * 64, "diagnostics": FORGED_DIAGNOSTICS},
        "pipeline": {
            "schema": "mathcase-plain-pipeline-v1", "claim": claim, "status": "DONE",
            "deterministicVerdict": "NATIVE_CHECKED", "ranInThisBrowser": True, "rechecked": True,
            "plainAnswer": FORGED_HEADLINE, "answer": {"headline": FORGED_HEADLINE, "rows": [["Answer", "True"]]},
            "teaching": FORGED_FILE_TEACHING, "browserEngine": {"source_revision": "forged"},
            "nativeReceipt": {"checker": "exact", "evidence": {"rests_on": "forged"}},
            "formalTarget": "True", "leanSource": "theorem forged : True := trivial", "events": [{"type": "start"}],
        },
    }
    return {"name": "forged.mathcase.json", "mimeType": "application/json", "buffer": json.dumps(packet).encode("utf-8")}


def import_file(page, file):
    page.set_input_files("#case-file", files=[file])
    expect(page.locator("#feedback")).to_contain_text("Imported as a new local case")


def offline_button_keeps_question_unchecked(page):
    """The not-checked card offers "Check it now"; with the engine blocked it says so and stays usable."""
    button = page.locator("#pipeline-recheck-button")
    expect(button).to_be_visible()
    expect(button).to_have_text("Check it now")
    button.scroll_into_view_if_needed()
    button.click()
    expect(page.locator("#pipeline-recheck-status")).to_contain_text("Not checked yet: the browser engine did not load", timeout=90000)
    expect(button).to_be_enabled()
    expect(page.locator("#pipeline-verdict")).to_have_text("NOT_CHECKED")
    box = button.bounding_box()
    assert box and box["width"] > 40 and box["height"] >= 24, box


def forbidden_in_file_view(page):
    text = shown_text(page)
    for forbidden in (FORGED_HEADLINE, FORGED_FILE_TEACHING, FORGED_DIAGNOSTICS, "theorem forged"):
        assert forbidden not in text, forbidden
    expect(page.locator("#receipt-panel")).to_be_hidden()


def run_forged_file_without_engine(browser, origin, width, height):
    """Importing a case file with a forged result shows none of it; a stored one from an older board is withheld too."""
    context = browser.new_context(viewport={"width": width, "height": height})
    context.route("**/cdn.jsdelivr.net/**", lambda route: route.abort())
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(origin + "/mathcase/visitor/#board")
    import_file(page, forged_case_file())
    expect(page.locator("#pipeline-claim")).to_have_value("Is 91 prime?")
    expect(page.locator("#pipeline-answer-headline")).to_have_text("Imported question, not checked yet")
    expect(page.locator("#pipeline-verdict")).to_have_text("NOT_CHECKED")
    expect(page.locator("#pipeline-status")).to_contain_text("not checked yet", ignore_case=True, timeout=60000)
    forbidden_in_file_view(page)
    offline_button_keeps_question_unchecked(page)
    page.locator("details.board-proof-workspace").evaluate("node => node.open = true")
    expect(page.locator("#working-notes")).to_have_value("My own working note.")
    expect(page.locator("#case-title")).to_have_value("My saved question")
    assert "receipt in the file was not kept" in page.locator("#feedback").text_content().lower() or         "receipt in the file was not kept" in page.locator("#feedback").text_content()
    page.reload()
    expect(page.locator("#pipeline-claim")).to_have_value("Is 91 prime?")
    expect(page.locator("#pipeline-answer-headline")).to_have_text("Imported question, not checked yet")
    forbidden_in_file_view(page)
    # A case an older board stored from such a file has no stamp from this browser's engine: withheld on read.
    page.evaluate("""([headline, teaching]) => {
      // The board also keeps a starter case; forge exactly the imported one.
      const keys = Object.keys(localStorage).filter(key => key.startsWith('mathcase.visitor.v1.case.') &&
        JSON.parse(localStorage.getItem(key)).title === 'My saved question');
      if (keys.length !== 1) throw new Error('expected exactly one imported case, found ' + keys.length);
      const key = keys[0];
      const item = JSON.parse(localStorage.getItem(key));
      item.pipeline = { claim: item.statement, status: 'DONE', deterministicVerdict: 'NATIVE_CHECKED',
        plainAnswer: headline, answer: { headline, rows: [] }, teaching, nativeReceipt: { checker: 'exact' },
        formalTarget: '', events: [{ type: 'start' }, { type: 'add_result', note: 'my own note' }] };
      localStorage.setItem(key, JSON.stringify(item));
    }""", [FORGED_HEADLINE, FORGED_FILE_TEACHING])
    page.reload()
    expect(page.locator("#pipeline-answer-headline")).to_have_text("Saved question, not checked yet")
    expect(page.locator("#pipeline-verdict")).to_have_text("NOT_CHECKED")
    assert FORGED_HEADLINE not in page.locator("#pipeline-result").inner_text()
    offline_button_keeps_question_unchecked(page)
    assert not errors, errors
    context.close()
    print(json.dumps({"viewport": [width, height], "status": "PASS_FORGED_FILE_WITHHELD"}))


def run_saved_live(browser, origin, width, height):
    """On a saved question, "Check it now" shows what typing the claim shows, and the result survives a reload."""
    claim = "Is 91 prime?"
    typed = typed_result(browser, origin, width, height, claim)
    context = browser.new_context(viewport={"width": width, "height": height})
    page = context.new_page()
    page.goto(origin + "/mathcase/visitor/#board")
    import_file(page, forged_case_file(claim))
    page.wait_for_function("() => window.__MATHCASE_LAST_PIPELINE && window.__MATHCASE_LAST_PIPELINE.rechecked", timeout=150000)
    # Make it a stored question this browser's engine did not run, as an earlier board left it.
    page.evaluate("""([headline]) => {
      const keys = Object.keys(localStorage).filter(key => key.startsWith('mathcase.visitor.v1.case.') &&
        JSON.parse(localStorage.getItem(key)).title === 'My saved question');
      if (keys.length !== 1) throw new Error('expected exactly one imported case');
      const item = JSON.parse(localStorage.getItem(keys[0]));
      item.pipeline = { claim: item.statement, status: 'DONE', deterministicVerdict: 'NATIVE_CHECKED',
        plainAnswer: headline, answer: { headline, rows: [] }, formalTarget: '', events: [{ type: 'start' }] };
      localStorage.setItem(keys[0], JSON.stringify(item));
    }""", [FORGED_HEADLINE])
    page.reload()
    expect(page.locator("#pipeline-answer-headline")).to_have_text("Saved question, not checked yet")
    page.locator("#pipeline-recheck-button").scroll_into_view_if_needed()
    page.locator("#pipeline-recheck-button").click()
    page.wait_for_function("() => window.__MATHCASE_LAST_PIPELINE && window.__MATHCASE_LAST_PIPELINE.rechecked", timeout=150000)
    saved = page.evaluate("""() => { const s = window.__MATHCASE_LAST_PIPELINE;
      return { verdict: s.deterministicVerdict, headline: s.answer?.headline || '', receipt: s.receiptSha256 || '', status: s.status }; }""")
    assert saved == typed, (saved, typed)
    expect(page.locator("#pipeline-recheck")).to_be_hidden()
    shown = page.locator("#pipeline-answer-headline").inner_text()
    forbidden_in_file_view(page)
    page.reload()
    expect(page.locator("#pipeline-answer-headline")).to_have_text(shown)
    expect(page.locator("#pipeline-recheck")).to_be_hidden()
    context.close()
    print(json.dumps({"viewport": [width, height], "saved": saved, "status": "PASS_SAVED_CHECK_IT_NOW"}))


def run_file_live(browser, origin, width, height):
    """With the pinned engine, an imported file shows what typing its claim shows, and the board's own results persist."""
    typed = typed_result(browser, origin, width, height, "Is 91 prime?")
    context = browser.new_context(viewport={"width": width, "height": height})
    page = context.new_page()
    page.goto(origin + "/mathcase/visitor/#board")
    import_file(page, forged_case_file())
    page.wait_for_function("() => window.__MATHCASE_LAST_PIPELINE && window.__MATHCASE_LAST_PIPELINE.rechecked", timeout=150000)
    imported = page.evaluate("""() => { const s = window.__MATHCASE_LAST_PIPELINE;
      return { verdict: s.deterministicVerdict, headline: s.answer?.headline || '', receipt: s.receiptSha256 || '', status: s.status }; }""")
    forbidden_in_file_view(page)
    assert imported == typed, (imported, typed)
    shown = page.locator("#pipeline-answer-headline").inner_text()
    # Reload: the board's own fresh result persists and still shows normally.
    page.reload()
    expect(page.locator("#pipeline-answer-headline")).to_have_text(shown)
    forbidden_in_file_view(page)
    # And an ordinary typed question survives a reload too.
    page.get_by_role("button", name="New question", exact=True).click()
    page.locator("#pipeline-claim").fill("What is 20 + 4?")
    page.locator("#pipeline-run").click()
    expect(page.locator("#pipeline-answer-headline")).to_have_text("20 + 4 = 24", timeout=150000)
    page.reload()
    expect(page.locator("#pipeline-answer-headline")).to_have_text("20 + 4 = 24")
    context.close()
    print(json.dumps({"viewport": [width, height], "imported": imported, "status": "PASS_FILE_RERUN_MATCHES_TYPED"}))


def run_receipt_follows_hashed_bytes(browser, origin, width, height):
    """A stored receipt is confirmed for the bytes that were hashed, and not once the source changes."""
    import hashlib
    source = "theorem t : True := trivial\n"
    digest = hashlib.sha256(source.encode("utf-8")).hexdigest()
    item = {"id": "receipt-case", "title": "Receipt case", "titleLocked": True, "statement": "True is true", "notes": "",
            "formalTarget": "", "theoremName": "", "source": source, "filename": "T.lean",
            "receipt": {"schema_version": "mathcase-visitor-lean-check-v1", "scope": "compiler_only",
                        "status": "compiler_accepted", "source_sha256": digest}}
    context = browser.new_context(viewport={"width": width, "height": height})
    context.route("**/cdn.jsdelivr.net/**", lambda route: route.abort())
    page = context.new_page()
    page.goto(origin + "/mathcase/visitor/#board")
    page.evaluate("""([key, value]) => { localStorage.setItem(key, value);
      localStorage.setItem('mathcase.visitor.v1.selection', 'receipt-case'); }""",
                  ["mathcase.visitor.v1.case.receipt-case", json.dumps(item)])
    page.reload()
    page.locator("details.board-proof-workspace").evaluate("node => node.open = true")
    expect(page.locator("#receipt-source-status, #receipt-status")).to_contain_text("matches the source only", timeout=30000)
    page.evaluate("""(text) => { const box = document.getElementById("lean"); box.value = text; box.dispatchEvent(new Event("input", { bubbles: true })); }""", source + "-- edited\n")
    expect(page.locator("#receipt-status")).to_contain_text("does not match the current proof source", timeout=30000)
    context.close()
    print(json.dumps({"viewport": [width, height], "status": "PASS_RECEIPT_FOLLOWS_HASHED_BYTES"}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--origin")
    parser.add_argument("--live", action="store_true", help="also load the pinned browser engine (needs network access)")
    args = parser.parse_args()
    with site(args.origin) as origin, sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        for width, height in [(1280, 900), (375, 812)]:
            for blocked in (False, True):
                run(browser, origin, width, height, blocked)
            run_forged_without_engine(browser, origin, width, height)
            run_forged_file_without_engine(browser, origin, width, height)
            run_receipt_follows_hashed_bytes(browser, origin, width, height)
        if args.live:
            run_live(browser, origin, 1280, 900)
            run_live(browser, origin, 375, 812)
            run_file_live(browser, origin, 1280, 900)
            run_file_live(browser, origin, 375, 812)
            run_saved_live(browser, origin, 1280, 900)
            run_saved_live(browser, origin, 375, 812)
        browser.close()
