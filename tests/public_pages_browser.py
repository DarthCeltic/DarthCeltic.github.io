"""Check MathCase startup in Chrome at desktop and phone widths.

Run python -B tests/public_pages_browser.py, optionally with --origin for a deployment.
"""

import argparse
import re

from playwright.sync_api import expect, sync_playwright

from fraction_share_browser import site


MAIN_PAGES = (
    "/mathcase/",
    "/mathcase/visitor/#board",
    "/mathcase/reader.html?scope=public#case/hero-prime-divisibility-r1",
    "/mathcase/about.html#lab-lemma",
    "/mathcase/results-index.html",
    "/mathcase/tools.html",
    "/mathcase/roadmap.html",
    "/mathcase/api/",
)
VIEWPORTS = ((1366, 900), (390, 844))


def startup_errors(browser, origin, width, height):
    context = browser.new_context(viewport={"width": width, "height": height})
    failures = []
    try:
        for path in MAIN_PAGES:
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on(
                "console",
                lambda message: errors.append(message.text) if message.type == "error" else None,
            )
            try:
                response = page.goto(origin + path, wait_until="load")
                assert response is not None and response.ok, f"{path}: navigation failed"
                expect(page.get_by_role("heading", level=1)).to_be_visible()
            finally:
                page.close()
            failures.extend(f"{width}x{height} {path}: {error}" for error in errors)
    finally:
        context.close()
    return failures


def front_door(browser, origin, width, height):
    context = browser.new_context(viewport={"width": width, "height": height})
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda message: errors.append(message.text) if message.type == "error" else None)
    page.goto(origin + "/mathcase/", wait_until="load")
    expect(page.locator("#home-question")).to_be_visible()
    expect(page.get_by_role("button", name="Check this question", exact=False)).to_be_visible()
    expect(page.locator(".sc-lede")).to_contain_text("Ask a math question in plain words")
    examples = page.locator(".sc-front-door-examples a")
    expect(examples).to_have_count(3)
    first_view = page.evaluate("""() => {
        const h = innerHeight;
        return [...document.querySelectorAll('h1,h2,h3,p,summary,label,button,a')]
            .filter(node => {
                const r = node.getBoundingClientRect();
                const hidden = node.closest('details:not([open])') && node.tagName !== 'SUMMARY';
                return !hidden && r.top < h && r.bottom > 0;
            })
            .map(node => node.innerText || node.textContent || '').join(' ');
    }""")
    assert not re.search(r"\b(?:Lean|receipt|pipeline)\b", first_view, re.I), first_view
    form = page.locator("form.sc-front-door")
    expect(form).to_have_attribute("action", "visitor/")
    expect(form).to_have_attribute("method", "get")
    expect(examples.first).to_have_attribute("href", re.compile(r"question=Is%2091%20prime"))
    form.locator("#home-question").fill("What is 2 + 2?")
    form.locator("button[type=submit]").click(no_wait_after=True)
    page.wait_for_url(re.compile(r"/mathcase/visitor/\?question="))
    expect(page.locator("#pipeline-result")).to_be_visible(timeout=30000)
    expect(page.locator("#pipeline-answer-headline")).to_have_text("2 + 2 = 4")
    assert not errors, errors
    context.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--origin")
    with site(parser.parse_args().origin) as origin, sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome")
        try:
            failures = []
            for width, height in VIEWPORTS:
                failures.extend(startup_errors(browser, origin, width, height))
            for width, height in ((375, 812), (1280, 900)):
                front_door(browser, origin, width, height)
            if failures:
                raise SystemExit("\n".join(failures))
            print(f"{len(MAIN_PAGES)} pages at {len(VIEWPORTS)} viewport sizes: no startup errors")
        finally:
            browser.close()
