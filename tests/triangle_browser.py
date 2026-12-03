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
    page.goto("about:blank")
    page.goto(origin + "/mathcase/tools.html#triangle-game", wait_until="domcontentloaded")
    section = page.locator("details:has(#triangle-game)").first
    if not section.evaluate("element => element.open"):
        section.locator(":scope > summary").click()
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
            context = browser.new_context(viewport=viewport, has_touch=viewport["width"] < 600)
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda error: errors.append(error.stack or str(error)))

            # The sample is a complete coloring, so its result must be visible
            # after the same two clicks a new visitor sees.
            page.goto(origin + "/mathcase/", wait_until="domcontentloaded")
            expect(page.locator("#triangle-check")).to_be_visible()
            expect(page.locator(".sc-hero").get_by_role("link", name="Work with Ryan")).to_be_visible()
            assert page.evaluate("document.documentElement.scrollWidth") == viewport["width"]
            expect(page.get_by_role("link", name="Proof walkthrough")).to_be_visible()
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
            page.get_by_role("link", name="Proof walkthrough").click()
            expect(page.locator("#judge-guide")).to_have_attribute("open", "")
            expect(page.get_by_role("link", name="Watch the submitted walkthrough ↗")).to_be_visible()

            # A pointer click must color an SVG line, and the numbered controls
            # must be able to complete a fresh coloring through the same state.
            open_tools(page, origin)
            graph = page.locator("#triangle-graph")
            graph.scroll_into_view_if_needed()
            lines = graph.locator(".edge-hit")
            assert lines.count() == 15
            for index, line in enumerate(lines.all(), start=1):
                # An interior point away from the symmetric midpoint crossings.
                point = line.evaluate("""line => {
                    const p = line.getPointAtLength(line.getTotalLength() * 0.37);
                    const screen = new DOMPoint(p.x, p.y).matrixTransform(line.getScreenCTM());
                    return {x: screen.x, y: screen.y};
                }""")
                if viewport["width"] < 600:
                    page.touchscreen.tap(point["x"], point["y"])
                else:
                    page.mouse.click(point["x"], point["y"])
                expect(line.locator("..")).to_have_attribute("data-color", "red")
                expect(graph.locator('.graph-edge[data-color="red"]')).to_have_count(index)
            check_status(page)
            pointer_status = page.locator("#triangle-status").inner_text()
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
                      "pointer_progress": "15 distinct diagram lines colored",
                      "pointer_verdict": pointer_status,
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
    results = [run({"width": w, "height": 900 if w == 1366 else 844}) for w in (1366, 390, 360)]
    args.out.joinpath("triangle-results.json").write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(results))


if __name__ == "__main__":
    main()
