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
    if width < 600:
        button = page.get_by_role("button", name="Check this question", exact=False).bounding_box()
        assert 44 <= button["height"] <= 72, button
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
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


def coverage_map(browser, origin, width, height, evidence_dir=None):
    context = browser.new_context(viewport={"width": width, "height": height})
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda message: errors.append(message.text) if message.type == "error" else None)
    try:
        page.goto(origin + "/mathcase/coverage.html", wait_until="load")
        expect(page.locator("#coverage-search")).to_be_visible()
        page.locator("#coverage-search").fill("bounded primality")
        expect(page.locator("[data-coverage-card]:visible")).to_have_count(1)
        expect(page.locator("#coverage-count")).to_contain_text("1 kind match")
        expect(page.locator("#coverage-bounded-primality")).to_be_visible()
        page.locator("#coverage-bounded-primality summary").click()
        expect(page.locator("#coverage-bounded-primality")).to_contain_text("Full limits and assumptions")
        page.locator("#coverage-state").select_option("answers")
        expect(page.locator("#coverage-count")).to_contain_text("No matching kind")
        page.locator("#coverage-search").fill("")
        expect(page.locator("[data-coverage-card]:visible")).not_to_have_count(0)
        for state in page.locator("[data-coverage-card]:visible").evaluate_all("cards => cards.map(card => card.dataset.state)"):
            assert state == "answers", state
        page.locator("#coverage-state").select_option("all")
        page.evaluate("document.querySelectorAll('.coverage-group, .coverage-check').forEach(node => node.open = true)")
        for zoom in (1, 2):
            page.evaluate("zoom => document.body.style.zoom = zoom", zoom)
            overflow = page.evaluate("""() => ({
                page: document.documentElement.scrollWidth > innerWidth + 1,
                containers: [...document.querySelectorAll('.coverage-group,.coverage-grid,.coverage-card,.coverage-check')]
                    .filter(node => node.scrollWidth > node.clientWidth + 1)
                    .map(node => node.id || node.className)
            })""")
            assert not overflow["page"] and not overflow["containers"], (width, zoom, overflow)
        assert not errors, errors
        if evidence_dir:
            evidence_dir.mkdir(parents=True, exist_ok=True)
            page.evaluate("document.body.style.zoom = 1")
            page.locator("#coverage-search").fill("bounded primality")
            page.screenshot(path=str(evidence_dir / f"coverage-primality-{width}.png"), full_page=True)
        print(f"coverage {width}x{height}: filters, methods, page/container widths at 100%/200%, no browser errors")
    finally:
        context.close()


def results_discovery(browser, origin, width, height):
    context = browser.new_context(viewport={"width": width, "height": height})
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda message: errors.append(message.text) if message.type == "error" else None)
    try:
        page.goto(origin + "/mathcase/results-index.html", wait_until="load")
        search = page.locator("#results-search")
        for query in ("R(6,6)", "R(6, 6)", "Paley", "ramsey-r66-lean-v1", "ramsey-r66-paley101-v1"):
            search.fill(query)
            card = page.locator("#update-r66")
            expect(card).to_be_visible()
            expect(card).to_contain_text("Known lower bound R(6,6) ≥ 102 · Paley graph on 101 vertices")
            expect(card).to_contain_text("Anonymous public-clone replay of a known Ramsey lower bound")
            expect(card.get_by_role("link", name="Lean witness and replay", exact=True)).to_have_attribute(
                "href", "https://github.com/DarthCeltic/MathCase/tree/main/reproduction/ramsey-r66-lean-v1")
            expect(card.get_by_role("link", name="Paley graph certificate and checker", exact=True)).to_have_attribute(
                "href", "https://github.com/DarthCeltic/MathCase/tree/main/reproduction/ramsey-r66-paley101-v1")
            expect(page.locator(".result-count")).to_have_text("1 record")
            assert page.locator("#results-groups").evaluate("node => node.scrollWidth <= node.clientWidth + 1")
        search.fill("Riemann")
        card = page.locator("#update-riemann")
        expect(card).to_be_visible()
        expect(card).to_contain_text("does not replay the upstream proof or elaborate its statements")
        expect(card.get_by_role("link", name="Run the four-file MathCase source check", exact=True)).to_be_visible()
        expect(card.get_by_role("link", name="Upstream proof verification and instructions", exact=True)).to_have_attribute(
            "href", "https://math.mit.edu/~drew/grh/")
        expect(page.locator(".result-count")).to_have_text("1 record")
        overflow = page.evaluate("""() => ({
            page: document.documentElement.scrollWidth > innerWidth + 1,
            containers: [...document.querySelectorAll('.results-groups,.result-group,.result-grid,.result-card,.result-card-footer')]
                .filter(node => node.scrollWidth > node.clientWidth + 1)
                .map(node => node.id || node.className)
        })""")
        assert not overflow["page"] and not overflow["containers"], (width, overflow)
        assert not errors, errors
        print(f"results {width}x{height}: six alias searches, evidence links, no overflow/browser errors")
    finally:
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
            for width, height in ((390, 844), (960, 900), (1152, 900), (1560, 900)):
                coverage_map(browser, origin, width, height)
            for width, height in VIEWPORTS:
                results_discovery(browser, origin, width, height)
            if failures:
                raise SystemExit("\n".join(failures))
            print(f"{len(MAIN_PAGES)} pages at {len(VIEWPORTS)} viewport sizes: no startup errors")
        finally:
            browser.close()
