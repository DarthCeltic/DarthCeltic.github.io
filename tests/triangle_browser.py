"""Exercise the three six-dot coloring inputs in a real signed-out browser."""
import argparse
import functools
import json
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


def open_tools(page, origin):
    page.goto(origin + "/mathcase/tools.html#triangle-game", wait_until="domcontentloaded")
    section = page.locator("details:has(#triangle-game)").first
    section.locator(":scope > summary").click()
    section.evaluate("element => { element.open = true; }")
    expect(page.locator("#triangle-graph")).to_be_visible()


def check_status(page):
    page.locator("#triangle-check").click()
    expect(page.locator("#triangle-status")).to_contain_text("Found")


def run(viewport):
    handler = functools.partial(QuietHandler, directory=ROOT)
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        origin = f"http://127.0.0.1:{server.server_port}"
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(channel="chrome")
            context = browser.new_context(viewport=viewport)
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda error: errors.append(error.stack or str(error)))

            # The sample is a complete coloring, so its result must be visible
            # after the same two clicks a new visitor sees.
            page.goto(origin + "/mathcase/", wait_until="domcontentloaded")
            expect(page.locator("#triangle-check")).to_be_visible()
            expect(page.get_by_role("link", name="About the creator · contact Ryan")).to_be_visible()
            expect(page.get_by_role("link", name="Devpost judges")).to_be_visible()
            # The verified-proof receipt leads the page; the puzzle follows the
            # proof exchange further down.
            receipt_box = page.locator(".sc-receipt").bounding_box()
            assert receipt_box and 0 <= receipt_box["y"] < viewport["height"], receipt_box
            board_box = page.locator(".puzzle-board").bounding_box()
            exchange_box = page.locator("#exchange").bounding_box()
            assert board_box and exchange_box and board_box["y"] > exchange_box["y"], (exchange_box, board_box)
            page.locator("#triangle-sample").click()
            check_status(page)
            sample_status = page.locator("#triangle-status").inner_text()
            page.evaluate("window.scrollTo(0, 0)")
            page.get_by_role("link", name="Devpost judges").click()
            assert page.locator("#judge-guide").evaluate("element => element.open")
            expect(page.get_by_role("link", name="Watch the submitted walkthrough ↗")).to_be_visible()

            # A pointer click must color an SVG line, and the numbered controls
            # must be able to complete a fresh coloring through the same state.
            open_tools(page, origin)
            graph_box = page.locator("#triangle-graph").bounding_box()
            assert graph_box
            page.locator("#triangle-graph").click(
                position={"x": graph_box["width"] * 160 / 320,
                          "y": graph_box["height"] * 28 / 250}
            )
            expect(page.locator("#triangle-status")).to_contain_text("1 of 15")
            open_tools(page, origin)
            page.locator("#triangle-game details.triangle-list").first.locator(":scope > summary").click()
            for button in page.locator("#triangle-edges .edge-choice").all():
                button.click()
            check_status(page)
            numbered_status = page.locator("#triangle-status").inner_text()

            if errors:
                raise AssertionError(errors)
            result = {"viewport": [viewport["width"], viewport["height"]],
                      "sample": sample_status, "numbered": numbered_status,
                      "pointer_progress": "1 of 15 lines colored",
                      "board_y": round(board_box["y"], 1),
                      "receipt_y": round(receipt_box["y"], 1)}
            context.close()
            browser.close()
            server.shutdown()
            thread.join(timeout=2)
            return result
        server.shutdown()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=False)
    results = [run({"width": 1366, "height": 900}), run({"width": 390, "height": 844})]
    args.out.joinpath("triangle-results.json").write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(results))


if __name__ == "__main__":
    main()
