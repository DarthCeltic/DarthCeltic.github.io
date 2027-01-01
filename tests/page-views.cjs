const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../page-views.js"), "utf8");
const site = "https://darthceltic.github.io";

function loadedScripts(url, navigator = {}, window = {}) {
  const scripts = [];
  const document = {
    createElement: () => ({ dataset: {} }),
    head: { appendChild: node => scripts.push(node) },
  };
  vm.runInNewContext(source, { document, location: new URL(url), navigator, window });
  return scripts;
}

test("loads both counters on any page of the public site with query, fragment and title withheld", () => {
  for (const path of [
    "/", "/index.html", "/mathcase/reader.html?scope=public#case/example",
    "/mathcase/", "/mathcase/index.html",
    "/mathcase/visitor/", "/mathcase/visitor/index.html", "/mathcase/visitor/?starter=prime#board",
    "/mathcase/scoreboard.html", "/projects/", "/determinex/",
  ]) {
    const window = {};
    const scripts = loadedScripts(site + path, {}, window);
    assert.equal(scripts.length, 2);
    assert.equal(scripts[0].src, "https://static.cloudflareinsights.com/beacon.min.js");
    assert.equal(JSON.parse(scripts[0].dataset.cfBeacon).spa, false);
    assert.equal(scripts[0].referrerPolicy, "no-referrer");
    assert.equal(scripts[1].src, "https://cloud.umami.is/script.js");
    assert.deepEqual({ ...scripts[1].dataset }, {
      websiteId: "f2aec7ce-4eb8-401f-857f-65e0289bf72a",
      domains: "darthceltic.github.io",
      doNotTrack: "true",
      excludeSearch: "true",
      excludeHash: "true",
      beforeSend: "mathcasePageViewFilter",
    });
    const sent = window.mathcasePageViewFilter("event", {
      website: "w", title: "private question",
      url: site + "/mathcase/visitor/?starter=prime#pipeline=c2VjcmV0",
      referrer: "https://www.example.com/post?id=7#frag", name: "check-question",
    });
    assert.deepEqual({ ...sent }, {
      website: "w", url: site + "/mathcase/visitor/",
      referrer: "https://www.example.com/post", name: "check-question",
    });
  }
});

test("respects privacy signals and excludes local previews and other hosts", () => {
  for (const url of ["http://localhost:8000/", "http://127.0.0.1:8765/mathcase/visitor/", "https://example.org/mathcase/"]) {
    assert.equal(loadedScripts(url).length, 0);
  }
  for (const prefs of [{ globalPrivacyControl: true }, { doNotTrack: "1" }, { msDoNotTrack: "1" }]) {
    assert.equal(loadedScripts(site, prefs).length, 0);
  }
  assert.equal(loadedScripts(site, {}, { doNotTrack: "yes" }).length, 0);
});

test("pages that promise no network connections do not load the counter", () => {
  const root = path.join(__dirname, "..");
  const counterFreePages = new Map([
    ["mathcase/index.html", "data-private-question-page"],
    ["mathcase/visitor/index.html", "data-private-question-page"],
    ["mathcase/knowledge-graph.html", "data-no-analytics"],
    ["knowledge-graph.html", "data-no-analytics"],
  ]);
  const notCounted = new Map([
    ["DarthCeltic-2027.html", "New Year page; a wish travels in the link, so no analytics or network by design"],
    ["rule30/index.html", "offline Rule 30 map; no analytics or network by design"],
    ["mathcase/provider-consent.html", "consent form is intentionally offline before a provider is selected"],
    ["mathcase/visitor/classroom.html", "offline assignment handout; no analytics or network by design"],
    ["mathcase/visitor/kit-order.html", "offline teaching case; no analytics or network by design"],
    ["mathcase/visitor/lab.html", "offline teaching case; no analytics or network by design"],
    ["mathcase/repair/index.html", "offline teaching case; no analytics or network by design"],
    ["mathcase/visitor/lesson.html", "offline teaching case; no analytics or network by design"],
    ["mathcase/visitor/midpoint.html", "offline teaching case; no analytics or network by design"],
    ["mathcase/visitor/model-workflow.html", "offline teaching case; no analytics or network by design"],
    ["mathcase/visitor/prime-envelope.html", "offline teaching case; no analytics or network by design"],
    ["mathcase/visitor/study-lab.html", "offline teaching case; no analytics or network by design"],
    ["mathcase/visitor/teacher-guide.html", "offline teaching case; no analytics or network by design"],
  ]);
  const pages = [];
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".html")) pages.push(full);
    }
  };
  walk(root);
  let counted = 0;
  for (const page of pages) {
    const html = fs.readFileSync(page, "utf8");
    const relative = path.relative(root, page).replaceAll(path.sep, "/");
    const loads = html.includes('src="/page-views.js"');
    const policy = (html.match(/Content-Security-Policy" content="([^"]+)"/) || [])[1];
    if (counterFreePages.has(relative)) {
      assert.equal(loads, false, `${relative}: no counter loader, including cached old versions`);
      assert.match(html, new RegExp("<html[^>]+" + counterFreePages.get(relative)));
      continue;
    }
    if (notCounted.has(relative)) {
      assert.equal(loads, false, page);
      assert.match(policy || "", /connect-src\s+'none'/, `${relative}: ${notCounted.get(relative)}`);
      continue;
    }
    assert.equal(loads, true, page);
    counted += 1;
    if (policy) {
      assert.match(policy, /script-src[^;]*https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js/, page);
      assert.match(policy, /connect-src[^;]*https:\/\/cloudflareinsights\.com\/cdn-cgi\/rum/, page);
      assert.match(policy, /script-src[^;]*https:\/\/cloud\.umami\.is\/script\.js/, page);
      assert.match(policy, /connect-src[^;]*https:\/\/gateway\.umami\.is\/api\/send/, page);
    }
  }
  for (const [relative] of notCounted) {
    assert.ok(pages.some(page => path.relative(root, page).replaceAll(path.sep, "/") === relative), `not-counted page missing: ${relative}`);
  }
  assert.ok(counted > 0);
});
