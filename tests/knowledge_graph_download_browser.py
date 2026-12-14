"""Offline browser checks using only the already published public-slice-v1 bytes."""
import argparse
import hashlib
import json
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright
from question_address_browser import ORIGIN, ROOT, routed_context

PIN = "82668e1d58873982226d137339945a30ca4ee895"
RAW = f"https://raw.githubusercontent.com/DarthCeltic/MathCase/{PIN}/reproduction/m15-m20-r2/evidence/knowledge-graph/public-slice-v1/"
DATA = ROOT / "mathcase/evidence/knowledge-graph/public-slice-v1"
FILES = {"manifest.json", "manifest.sha256", "index.jsonl", "records.jsonl", "records.sha256"}


def context_for(browser, width, corrupt=False, scheme="dark"):
    context, _ = routed_context(browser, viewport={"width": width, "height": 850},
                                color_scheme=scheme, has_touch=width < 620,
                                is_mobile=width < 620)
    requests = []
    context.on("request", lambda request: requests.append(request.url))

    def source(route):
        name = urlsplit(route.request.url).path.rsplit("/", 1)[-1]
        assert name in FILES
        payload = (DATA / name).read_bytes()
        if corrupt and name == "records.jsonl":
            payload = bytes([payload[0] ^ 1]) + payload[1:]
        route.fulfill(body=payload, headers={"Access-Control-Allow-Origin": "*"}, content_type="application/octet-stream")

    context.route(RAW + "*", source)
    return context, requests


def readable(page):
    """Measure rendered text, compositing ancestor backgrounds, not CSS tokens."""
    result = page.evaluate("""() => {
      const rgb = value => value.match(/[\\d.]+/g).map(Number);
      const over = (a,b) => [0,1,2].map(i => a[i]*(a[3]??1)+b[i]*(1-(a[3]??1)));
      const background = el => {
        const chain=[]; for(let e=el;e;e=e.parentElement) chain.unshift(e);
        return chain.reduce((bg,e)=>over(rgb(getComputedStyle(e).backgroundColor),bg),[255,255,255]);
      };
      const lum = c => c.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
                        .reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
      const ratio = (a,b) => (Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
      const rows=[];
      for(const el of document.querySelectorAll('.library-panel *, .plain-example, .plain-example *')) {
        if(!el.checkVisibility() || !el.getClientRects().length) continue;
        const own=[...el.childNodes].some(n=>n.nodeType===3 && n.textContent.trim());
        if(!own && !el.matches('input,button')) continue;
        const style=getComputedStyle(el), bg=background(el);
        let fg=over(rgb(style.color),bg);
        for(let e=el;e;e=e.parentElement) {
          const opacity=Number(getComputedStyle(e).opacity);
          if(opacity<1) fg=over([...fg,opacity],background(e.parentElement));
        }
        rows.push({text:(el.innerText||el.value||el.placeholder||'').slice(0,65),ratio:ratio(fg,bg)});
        if(el.matches('input') && !el.value) {
          const placeholder=getComputedStyle(el,'::placeholder');
          rows.push({text:'placeholder',ratio:ratio(over([...rgb(placeholder.color).slice(0,3),Number(placeholder.opacity)],bg),bg)});
        }
      }
      return {count:rows.length,min:Math.min(...rows.map(r=>r.ratio)),bad:rows.filter(r=>r.ratio<4.5),
              width:innerWidth,documentWidth:document.documentElement.scrollWidth};
    }""")
    assert not result["bad"], result
    assert result["documentWidth"] <= result["width"] + 1, result
    return result


def activate(locator, width):
    locator.scroll_into_view_if_needed()
    if width < 620:
        locator.tap()
    else:
        locator.click()


def disclosures(page, width):
    activate(page.locator("#open-example"), width)
    expect(page.locator("#graph-detail")).to_be_visible()
    # Use actual hit-testing for every disclosure, including the off-screen ones.
    for detail in page.locator(".library-panel details").all():
        summary = detail.locator(":scope > summary")
        if detail.get_attribute("open") is None:
            activate(summary, width)
        expect(detail).to_have_attribute("open", "")
    result = readable(page)
    statement = page.locator("#graph-detail pre").inner_text()
    assert len(statement) > 30
    # Visible IDs, paths and statements retain their complete published bytes.
    records = [json.loads(line) for line in (DATA / "records.jsonl").read_text(encoding="utf-8").splitlines()]
    record = next(row for row in records if row["lean_statement_exact"] == statement)
    expect(page.locator("#graph-detail")).to_contain_text(record["case_id"])
    for value in (record["source"]["sha256"], record["receipt"]["row_sha256"]):
        expect(page.locator("#graph-detail")).to_contain_text(value)
    links = page.locator("#graph-detail .library-links a")
    assert len(links.all()) == 2
    assert record["source"]["package_path"] in links.first.get_attribute("href")
    for link in links.all():
        link.hover()
        readable(page)
    # Keyboard focus is independently visible against the light card.
    summary = page.locator("#graph-detail details > summary").first
    summary.focus()
    summary.press("Tab")
    focus = page.evaluate("""() => {
      const el=document.activeElement, s=getComputedStyle(el);
      const rgb = value => value.match(/[\\d.]+/g).map(Number);
      let bg=[255,255,255], chain=[];
      for(let e=el;e;e=e.parentElement) chain.unshift(e);
      for(const e of chain) {
        const c=rgb(getComputedStyle(e).backgroundColor), a=c[3]??1;
        bg=bg.map((v,i)=>c[i]*a+v*(1-a));
      }
      const lum=c=>c.slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
                       .reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
      const a=lum(rgb(s.outlineColor)), b=lum(bg);
      return {width:parseFloat(s.outlineWidth),style:s.outlineStyle,
              ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};
    }""")
    assert focus["width"] >= 3 and focus["style"] == "solid", focus
    assert focus["ratio"] >= 3, focus
    result["focus"] = focus
    # Close/reopen after scrolling, rather than setting the open attribute.
    for detail in page.locator(".library-panel details").all():
        summary = detail.locator(":scope > summary")
        activate(summary, width)
        expect(detail).not_to_have_attribute("open", "")
        activate(summary, width)
        expect(detail).to_have_attribute("open", "")
    assert page.locator("#graph-detail pre").inner_text() == statement
    readable(page)
    return result


def run(browser, width, scheme="dark", screenshots=None):
    context, requests = context_for(browser, width, scheme=scheme)
    page = context.new_page()
    page.goto(ORIGIN + "/mathcase/knowledge-graph.html", wait_until="networkidle")
    button = page.locator("#download-graph")
    expect(button).to_be_disabled()
    initial = readable(page)
    assert not any(url.startswith(RAW) for url in requests)
    page.locator("#load-graph").click()
    expect(button).to_be_enabled(timeout=30000)
    expanded = disclosures(page, width)
    if screenshots:
        page.locator("#graph-detail").scroll_into_view_if_needed()
        page.screenshot(path=str(screenshots / f"graph-{width}-{scheme}.png"))
    page.locator("#graph-search").fill("unshared-local-search")
    readable(page)
    with page.expect_download(timeout=30000) as download_event:
        button.click()
    download = download_event.value
    assert download.suggested_filename == "mathcase-public-graph.json"
    payload = Path(download.path()).read_bytes()
    graph = json.loads(payload)
    assert graph["directed"] is True and graph["multigraph"] is True
    assert len([node for node in graph["nodes"] if node["type"] == "theorem_record"]) == 4262
    assert len(graph["links"]) == 8524
    assert graph["graph"]["mathematical_replay"] is False
    assert b"unshared-local-search" not in payload
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1"), width
    assert all(url.startswith(ORIGIN) or url.startswith(RAW) for url in requests)
    assert len([url for url in requests if url.startswith(RAW)]) == 5
    digest = hashlib.sha256(payload).hexdigest()
    counts = {kind: sum(node["type"] == kind for node in graph["nodes"]) for kind in ["theorem_record", "recorded_source", "recorded_receipt_row"]}
    context.close()
    print(f"{width}px {scheme}: measured contrast, expanded disclosures/taps/focus, gated download,4262 records,8524 links, no tracking/query export/overflow PASS", flush=True)
    return {"width": width, "scheme": scheme, "initial": initial, "expanded": expanded,
            "sha256": digest, "bytes": len(payload), "counts": counts}


def rejected(browser):
    context, requests = context_for(browser, 375, corrupt=True)
    page = context.new_page()
    downloads = []
    page.on("download", lambda download: downloads.append(download))
    page.goto(ORIGIN + "/mathcase/knowledge-graph.html", wait_until="networkidle")
    page.locator("#download-graph").dispatch_event("click")
    expect(page.locator("#graph-status")).to_contain_text("Load and verify")
    page.locator("#load-graph").click()
    expect(page.locator("#graph-status")).to_contain_text("checksum chain", timeout=30000)
    expect(page.locator("#download-graph")).to_be_disabled()
    readable(page)
    page.locator("#download-graph").dispatch_event("click")
    assert not downloads
    assert all(url.startswith(ORIGIN) or url.startswith(RAW) for url in requests)
    context.close()
    print("corrupt same-size snapshot and export-before-load: refused, no download PASS", flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--evidence", type=Path)
    parser.add_argument("--screenshots", type=Path)
    args = parser.parse_args()
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        try:
            if args.screenshots:
                args.screenshots.mkdir(parents=True, exist_ok=True)
            results = [run(browser, width, scheme, args.screenshots)
                       for scheme in ["dark", "light"] for width in [320, 375, 390, 1280]]
            assert len({row["sha256"] for row in results}) == 1
            rejected(browser)
            if args.evidence:
                args.evidence.write_text(json.dumps({"snapshot_commit": PIN, "runs": results, "corrupt_refused": True}, indent=2) + "\n", encoding="utf-8")
        finally:
            browser.close()


if __name__ == "__main__":
    main()
