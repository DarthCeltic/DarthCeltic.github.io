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

test("loads one beacon on the portfolio, MathCase home, board and saved reader and disables SPA tracking", () => {
  for (const path of [
    "/", "/index.html", "/mathcase/reader.html?scope=public#case/example",
    "/mathcase/", "/mathcase/index.html",
    "/mathcase/visitor/", "/mathcase/visitor/index.html", "/mathcase/visitor/?starter=prime#board",
  ]) {
    const scripts = loadedScripts(site + path);
    assert.equal(scripts.length, 1);
    assert.equal(scripts[0].src, "https://static.cloudflareinsights.com/beacon.min.js");
    assert.equal(JSON.parse(scripts[0].dataset.cfBeacon).spa, false);
    assert.equal(scripts[0].referrerPolicy, "no-referrer");
  }
});

test("respects privacy signals and excludes local previews and other pages", () => {
  for (const url of ["http://localhost:8000/", "http://127.0.0.1:8765/mathcase/visitor/", site + "/mathcase/tools.html", site + "/mathcase/scoreboard.html"]) {
    assert.equal(loadedScripts(url).length, 0);
  }
  for (const prefs of [{ globalPrivacyControl: true }, { doNotTrack: "1" }, { msDoNotTrack: "1" }]) {
    assert.equal(loadedScripts(site, prefs).length, 0);
  }
  assert.equal(loadedScripts(site, {}, { doNotTrack: "yes" }).length, 0);
});
