"""Test pipeline share navigation with persistent and unavailable browser storage."""

import argparse
import base64
import json

from playwright.sync_api import expect, sync_playwright

from fraction_share_browser import site


def share(origin, claim, legacy):
    memo = {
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
        expect(page.locator("#pipeline-verdict")).to_have_text("NOT_INTERPRETED")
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


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--origin")
    with site(parser.parse_args().origin) as origin, sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        for width, height in [(1366, 900), (390, 844)]:
            for blocked in (False, True):
                run(browser, origin, width, height, blocked)
        browser.close()
