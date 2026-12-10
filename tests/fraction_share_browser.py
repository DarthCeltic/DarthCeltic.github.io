"""Exercise a visitor-made fraction receipt across fresh Chrome contexts.

Run with python tests/fraction_share_browser.py from the Pages checkout.
Pass --origin https://darthceltic.github.io to check the deployed page.
"""

import argparse
import base64
import functools
import json
from contextlib import contextmanager
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


@contextmanager
def site(origin):
    if origin:
        yield origin.rstrip("/")
        return
    root = Path(__file__).resolve().parents[1]
    handler = functools.partial(QuietHandler, directory=str(root))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}"
        finally:
            server.shutdown()
            thread.join()


def run(browser, origin, width, height):
    viewport = {"width": width, "height": height}
    errors = []
    context = browser.new_context(viewport=viewport, permissions=["clipboard-read", "clipboard-write"])
    page = context.new_page()
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(origin + "/mathcase/tools.html#fraction-identity")
    submit = page.get_by_role("button", name="Check these fractions")
    fields = [page.locator("#fraction-" + name) for name in ("n", "x", "y", "z")]
    for values, message in [
        (("21", "0", "1", "2"), "positive"),
        (("21", "7", "7", "7"), "different"),
        (("21", "7", "63", "126"), "1/6"),
    ]:
        for field, value in zip(fields, values):
            field.fill(value)
        submit.click()
        expect(page.locator("#fraction-status")).to_contain_text(message)
    receipts = []
    for z, label, digest in [
        ("6575160", "Verified.", "894e5a10a1ed91898bc6fd0f58e24e5449fc275e55a079f7039586ad68495b02"),
        ("6575161", "Does not match.", "2fb1e2e1bf58a9444de7b98c7bd85d1eef50537a0413dd288581769f10bc516e"),
    ]:
        for field, value in zip(fields, ("157", z, "40", "2094")):
            field.fill(value)
        submit.click()
        page.get_by_role("button", name="Copy receipt link").click()
        url = page.evaluate("navigator.clipboard.readText()")
        expect(page.locator("#fraction-board-link")).to_have_attribute("href", "visitor/#" + urlsplit(url).fragment)
        guest = browser.new_context(viewport=viewport, permissions=["clipboard-read", "clipboard-write"])
        board = guest.new_page()
        board.on("pageerror", lambda error: errors.append(str(error)))
        board.goto(url)
        expect(board.locator("#fraction-verdict")).to_contain_text(label)
        if z.endswith("0"):
            expect(board.locator("#fraction-verdict")).to_contain_text("Both sides equal")
        else:
            expect(board.locator("#fraction-verdict")).to_contain_text("add up to")
        assert board.url == url
        expect(board.locator("#board-start")).to_be_hidden()
        expect(board.locator("#copy-fraction-link")).to_be_in_viewport()
        board.get_by_role("button", name="Copy link to this receipt").click()
        assert board.evaluate("navigator.clipboard.readText()") == url
        board.reload()
        expect(board.locator("#fraction-verdict")).to_contain_text(label)
        assert board.locator("#fraction-fingerprint").text_content() == digest
        receipt = json.loads(base64.urlsafe_b64decode(url.split("=", 1)[1] + "==="))
        receipt["verdict"] = "IDENTITY_FALSE" if z.endswith("0") else "IDENTITY_VERIFIED"
        token = base64.urlsafe_b64encode(json.dumps(receipt).encode()).decode().rstrip("=")
        board.goto(origin + "/mathcase/visitor/#fraction-receipt=" + token)
        expect(board.locator("#fraction-open-status")).to_contain_text("fingerprint does not match")
        expect(board.locator("#fraction-result")).to_be_hidden()
        guest.close()
        receipts.append(digest)
    page.goto(origin + "/mathcase/visitor/#fraction-receipt=AAAA")
    expect(page.locator("#fraction-open-status")).to_contain_text("The fraction receipt link is malformed.")
    expect(page.locator("#fraction-result")).to_be_hidden()
    page.goto(origin + "/mathcase/visitor/")
    for question, answer in [
        ("Is 91 prime?", "91 is not prime"),
        ("What is 2 + 2?", "4"),
        ("A train travels 60 miles in 1.5 hours. What is its average speed?", "40 mph"),
        ("Every prime that divides n² divides n.", "divides its root"),
        ("Is 4/21 equal to 1/6 + 1/63 + 1/126?", "fractions match"),
    ]:
        page.locator("#pipeline-claim").fill(question)
        page.locator("#pipeline-run").click()
        expect(page.locator("#pipeline-answer-headline")).to_contain_text(answer)
    page.get_by_role("link", name="Open the fraction receipt").click()
    expect(page.locator("#fraction-verdict")).to_contain_text("Verified.")
    assert not errors, errors
    print(json.dumps({"viewport": viewport, "replayed": receipts, "questions": 5, "page_errors": errors}))
    context.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--origin")
    with site(parser.parse_args().origin) as origin, sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        for width, height in [(1366, 900), (390, 844)]:
            run(browser, origin, width, height)
        browser.close()
