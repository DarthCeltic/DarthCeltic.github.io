"""Exercise the local home-to-board handoff without sending any network traffic.

Requests to the public origin are fulfilled from this checkout. All other
requests are recorded and blocked. This tests address/header privacy, not an
engine calculation or a live deployment.
"""

import argparse
import json
import mimetypes
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = "https://darthceltic.github.io"
QUESTION = "What is 43 + 28?"


def routed_context(browser, **options):
    context = browser.new_context(**options)
    requests = []

    def route(request_route):
        request = request_route.request
        requests.append((request.url, request.all_headers(), request.post_data or ""))
        parsed = urlsplit(request.url)
        if parsed.netloc != "darthceltic.github.io":
            request_route.abort()
            return
        relative = unquote(parsed.path).lstrip("/")
        target = (ROOT / relative).resolve()
        if not target.is_relative_to(ROOT):
            request_route.abort()
            return
        if target.is_dir():
            target /= "index.html"
        if not target.is_file():
            request_route.fulfill(status=404, body="Not found")
            return
        request_route.fulfill(
            status=200, body=target.read_bytes(),
            content_type=mimetypes.guess_type(str(target))[0] or "application/octet-stream",
        )

    context.route("**/*", route)
    return context, requests


def private_requests(requests, question, legacy=False, page_view=None):
    analytics = []
    for index, (url, headers, body) in enumerate(requests):
        # An explicitly opened old link necessarily has one incoming question URL.
        # It must never appear again, including as a Referer on a subresource.
        text = str(headers) + body
        if not (legacy and index == 0):
            text += url
        assert question not in unquote(text), (index, "question in request")
        assert quote(question, safe="") not in text
        if any(host in url for host in ("cloudflareinsights.com", "umami.is")):
            assert url == "https://gateway.umami.is/api/send"
            assert "referer" not in headers and "cookie" not in headers
            assert headers["content-type"] == "application/json"
            analytics.append(json.loads(body))
    expected = [] if page_view is None else [{
        "type": "event",
        "payload": {
            "website": "f2aec7ce-4eb8-401f-857f-65e0289bf72a",
            "hostname": "darthceltic.github.io",
            "url": page_view,
        },
    }]
    assert analytics == expected, analytics


def run(browser, width, screenshots=None):
    context, requests = routed_context(browser)
    page = context.new_page()
    page.goto(ORIGIN + "/mathcase/visitor/", wait_until="networkidle")
    private_requests(requests, QUESTION, page_view="/mathcase/visitor/")
    context.close()

    for action in ("click", "enter", "example"):
        context, requests = routed_context(browser, viewport={"width": width, "height": 850})
        page = context.new_page()
        page.goto(ORIGIN + "/mathcase/", wait_until="networkidle")
        expect(page.locator("#home-check-question")).to_be_enabled()
        question = "What is 8 + 6?" if action == "example" else QUESTION
        page.locator("#home-question").fill(question)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
        assert page.locator('a[href*="?question="]').count() == 0
        if screenshots and action == "click":
            screenshots.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(screenshots / f"home-{width}.png"))
        if action == "click":
            page.locator("#home-check-question").click()
        elif action == "enter":
            page.locator("#home-question").press("Enter")
        else:
            page.locator("[data-home-question]").first.click()
        expect(page.locator("#pipeline-claim")).to_have_value(question)
        assert page.locator('a[href*="?question="]').count() == 0
        assert page.url == ORIGIN + "/mathcase/visitor/#board"
        assert page.evaluate("sessionStorage.getItem('mathcase.visitor.pending-question.v1')") is None
        page.wait_for_timeout(250)
        private_requests(requests, question, page_view="/mathcase/")
        page.reload(wait_until="networkidle")
        assert "?" not in page.url
        private_requests(requests, question, page_view="/mathcase/")
        context.close()

    context, requests = routed_context(browser, java_script_enabled=False)
    page = context.new_page()
    page.goto(ORIGIN + "/mathcase/", wait_until="networkidle")
    page.locator("#home-question").fill(QUESTION)
    page.locator("#home-question").press("Enter")
    expect(page.locator("#home-check-question")).to_be_disabled()
    assert page.url == ORIGIN + "/mathcase/"
    assert page.locator('form input[name="question"]').count() == 0
    private_requests(requests, QUESTION)
    context.close()

    context, requests = routed_context(browser)
    page = context.new_page()
    page.goto(ORIGIN + "/mathcase/visitor/#board", wait_until="domcontentloaded")
    page.locator("#start-arithmetic").click()
    expect(page.locator("#pipeline-claim")).to_have_value("What is 2 + 2?")
    assert page.url == ORIGIN + "/mathcase/visitor/#board"
    private_requests(requests, "What is 2 + 2?")
    context.close()

    # Validate the original length before trimming; never let an input limit
    # silently turn a pasted expression into a different question.
    context, requests = routed_context(browser)
    page = context.new_page()
    page.goto(ORIGIN + "/mathcase/", wait_until="networkidle")
    oversized = "8" + " " * 3999 + "+ 13"
    page.locator("#home-question").fill(oversized)
    page.locator("#home-question").press("Enter")
    expect(page.locator("#home-question")).to_have_value(oversized)
    expect(page.locator("#home-question-status")).to_contain_text("4,000")
    assert page.url == ORIGIN + "/mathcase/"
    private_requests(requests, oversized, page_view="/mathcase/")
    context.close()

    # Denial on first access and failure after a successful capability probe.
    for denial in ("initial", "write"):
        context, requests = routed_context(browser)
        if denial == "initial":
            context.add_init_script("Object.defineProperty(window, 'sessionStorage', {get(){throw new Error('denied')}})")
        page = context.new_page()
        page.goto(ORIGIN + "/mathcase/", wait_until="networkidle")
        page.locator("#home-question").fill(QUESTION)
        if denial == "write":
            page.evaluate("() => { Storage.prototype.setItem = function(){throw new Error('full')}; }")
            page.locator("#home-check-question").click()
        else:
            expect(page.locator("#home-check-question")).to_be_disabled()
        expect(page.locator("#home-question-status")).to_contain_text("privately")
        expect(page.locator("#home-question")).to_have_value(QUESTION)
        assert page.url == ORIGIN + "/mathcase/"
        private_requests(requests, QUESTION, page_view="/mathcase/")
        context.close()

    context, requests = routed_context(browser)
    page = context.new_page()
    page.goto(ORIGIN + "/mathcase/visitor/?question=" + quote(QUESTION), wait_until="domcontentloaded")
    expect(page.locator("#pipeline-claim")).to_have_value(QUESTION)
    assert page.url == ORIGIN + "/mathcase/visitor/#board"
    page.wait_for_timeout(500)
    private_requests(requests, QUESTION, legacy=True)
    page.reload(wait_until="networkidle")
    private_requests(requests, QUESTION, legacy=True)
    context.close()
    print(f"{width}px: click/Enter/example, no-JS, denied/full storage, legacy/reload, headers and fixed-path counts PASS")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--widths", default="320,375,390,1280")
    parser.add_argument("--channel", default="chrome")
    parser.add_argument("--screenshots", type=Path)
    args = parser.parse_args()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel=args.channel)
        try:
            for width in map(int, args.widths.split(",")):
                run(browser, width, args.screenshots)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
