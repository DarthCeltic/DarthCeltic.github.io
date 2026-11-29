"""Exercise the real visitor page, downloads, and signed-out receipt check."""
import argparse
import functools
import hashlib
import json
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from verify_fraction_receipt import HASHED_FIELDS, verify

ROOT = Path(__file__).resolve().parents[1]


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


def test_visitor(browser, origin, viewport, receipt_path):
    context = browser.new_context(viewport=viewport, accept_downloads=True)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(error.stack or str(error)))
    page.route("**/*", lambda route: route.continue_()
               if route.request.url.startswith(origin + "/") else route.abort())
    page.goto(origin + "/mathcase/", wait_until="domcontentloaded")
    page.locator("#triangle-sample").click()
    page.locator("#triangle-check").click()
    expect(page.locator("#triangle-status")).to_contain_text("Found")
    page.get_by_role("link", name="Try your own denominator").click()
    field = page.get_by_role("textbox", name="Denominator", exact=True)
    search = page.get_by_role("button", name="Find three fractions")
    status = page.locator("#egypt-status")
    expect(field).to_be_visible()
    expect(page.locator("#visitor-egypt-form details")).to_have_js_property("open", False)
    field.fill("157")
    search.click()
    expect(status).to_contain_text("4/157 =")
    page.locator("#egypt-save").click()
    expect(page.locator("#egypt-save-status")).to_contain_text("Receipt saved")
    expect(status).to_contain_text("4/157 =")
    with page.expect_download() as pending_download:
        page.locator("#egypt-download").click()
    pending_download.value.save_as(receipt_path)
    receipt = json.loads(receipt_path.read_bytes())
    result = verify(receipt)
    if result["n"] != 157 or result["denominators"] != [40, 2094, 6575160]:
        # The first witness is deterministic for the default search bounds.
        raise AssertionError(result)
    records = page.evaluate("JSON.parse(localStorage.getItem('mathcase.visitorReceipts.v1'))")
    if records[0]["receipt_sha256"] != receipt["receipt_sha256"]:
        raise AssertionError("saved and downloaded receipts differ")

    receipt["candidate"]["z"] = str(int(receipt["candidate"]["z"]) + 1)
    body = {key: receipt[key] for key in HASHED_FIELDS}
    receipt["receipt_sha256"] = hashlib.sha256(
        json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode()
    ).hexdigest()
    try:
        verify(receipt)
    except ValueError as error:
        if str(error) != "fraction identity failed":
            raise
    else:
        raise AssertionError("changed witness passed with a refreshed digest")

    field.fill("14")
    expect(page.locator("#egypt-download")).to_be_disabled()
    search.click()
    expect(status).to_contain_text("leaves 1 when divided by 12")
    expect(page.locator("#egypt-download")).to_be_disabled()
    field.fill("181")
    search.click()
    expect(status).to_contain_text("4/181 =")
    if not page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"):
        raise AssertionError(f"page overflows at {viewport['width']}px")
    if errors:
        raise AssertionError(errors)
    context.close()
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--channel", help="Use installed Chrome with --channel chrome")
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=False)
    handler = functools.partial(QuietHandler, directory=ROOT)
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            origin = f"http://127.0.0.1:{server.server_port}"
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(channel=args.channel)
                for width, height in ((1366, 900), (390, 844)):
                    result = test_visitor(browser, origin, {"width": width, "height": height},
                                          args.out / f"receipt-{width}.json")
                    print(json.dumps({"viewport": [width, height], **result}))
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
