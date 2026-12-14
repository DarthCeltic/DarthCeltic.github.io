"""Guard the shared visitor CSS, teacher attribution and board discovery."""
import argparse

from playwright.sync_api import expect, sync_playwright
from question_address_browser import ORIGIN, routed_context


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--widths", default="320,375,390,1280")
    args = parser.parse_args()
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        try:
            for width in map(int, args.widths.split(",")):
                context, requests = routed_context(browser, viewport={"width": width, "height": 850})
                page = context.new_page()
                page.goto(ORIGIN + "/mathcase/visitor/teacher-guide.html#test-an-idea", wait_until="networkidle")
                expect(page.locator("#test-an-idea-title")).to_be_in_viewport()
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1"), width
                expect(page.locator('#test-an-idea a[href="https://mathworld.wolfram.com/Inclusion-ExclusionPrinciple.html"]')).to_have_attribute("rel", "noreferrer")
                page.locator("#test-an-idea a", has_text="your board").click()
                assert page.url.endswith("/mathcase/visitor/index.html#board")
                expect(page.locator('a[href="teacher-guide.html#test-an-idea"]')).to_be_visible()
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1"), width
                assert all(url.startswith(ORIGIN) for url, _, _ in requests)
                context.close()
                print(f"{width}px: teacher/board discovery, attribution and no overflow PASS", flush=True)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
