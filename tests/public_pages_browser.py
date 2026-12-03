"""Check MathCase startup in Chrome at desktop and phone widths.

Run python -B tests/public_pages_browser.py, optionally with --origin for a deployment.
"""

import argparse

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


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--origin")
    with site(parser.parse_args().origin) as origin, sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome")
        try:
            failures = []
            for width, height in VIEWPORTS:
                failures.extend(startup_errors(browser, origin, width, height))
            if failures:
                raise SystemExit("\n".join(failures))
            print(f"{len(MAIN_PAGES)} pages at {len(VIEWPORTS)} viewport sizes: no startup errors")
        finally:
            browser.close()
