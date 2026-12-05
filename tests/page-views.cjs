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

test("loads one beacon on any page of the public site and disables SPA tracking", () => {
  for (const path of [
    "/", "/index.html", "/mathcase/reader.html?scope=public#case/example",
    "/mathcase/", "/mathcase/index.html",
    "/mathcase/visitor/", "/mathcase/visitor/index.html", "/mathcase/visitor/?starter=prime#board",
    "/mathcase/scoreboard.html", "/projects/", "/determinex/",
  ]) {
    const scripts = loadedScripts(site + path);
    assert.equal(scripts.length, 1);
    assert.equal(scripts[0].src, "https://static.cloudflareinsights.com/beacon.min.js");
    assert.equal(JSON.parse(scripts[0].dataset.cfBeacon).spa, false);
    assert.equal(scripts[0].referrerPolicy, "no-referrer");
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
    const loads = html.includes('src="/page-views.js"');
    const policy = (html.match(/Content-Security-Policy" content="([^"]+)"/) || [])[1];
    if (policy && policy.includes("connect-src 'none'")) {
      assert.equal(loads, false, page);
      continue;
    }
    assert.equal(loads, true, page);
    counted += 1;
    if (policy) {
      assert.match(policy, /script-src[^;]*https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js/, page);
      assert.match(policy, /connect-src[^;]*https:\/\/cloudflareinsights\.com\/cdn-cgi\/rum/, page);
    }
  }
  assert.ok(counted > 0);
});
