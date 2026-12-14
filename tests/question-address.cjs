const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

test("question pages fail closed without script and suppress counters on the public origin", () => {
  for (const file of ["mathcase/index.html", "mathcase/visitor/index.html"]) {
    const html = read(file);
    assert.match(html, /<html[^>]+data-private-question-page/);
    assert.doesNotMatch(html, /src="\/page-views\.js(?:\?|\")/);
    assert.doesNotMatch(html, /[?&]question=/);
    assert.match(html, /<meta name="referrer" content="no-referrer">/);
    assert.ok(html.indexOf('name="referrer"') < html.indexOf('<link'));
    const scripts = [];
    vm.runInNewContext(read("page-views.js"), {
      document: {
        documentElement: { hasAttribute: name => name === "data-private-question-page" },
        createElement: () => ({dataset: {}}), head: {appendChild: script => scripts.push(script)},
      },
      location: new URL("https://darthceltic.github.io/" + file + "?question=example"),
      navigator: {}, window: {},
    });
    assert.equal(scripts.length, 0);
  }
  const home = read("mathcase/index.html");
  assert.doesNotMatch(home, /name="question"|[?&]question=|maxlength=/);
  assert.match(home, /id="home-check-question"[^>]*type="button"[^>]*disabled/);
  assert.match(home, /<noscript>/);
});

test("home handoff uses only browser session storage and a fixed board address", () => {
  const home = read("mathcase/showcase.js").split("// Turns each result card")[0];
  assert.match(home, /sessionStorage\.setItem\(key, question\)/);
  assert.match(home, /rawQuestion\.length > 4000/);
  assert.match(home, /new URL\("visitor\/#board", window\.location\.href\)/);
  assert.doesNotMatch(home, /fetch\(|sendBeacon|URLSearchParams|encodeURIComponent/);
});
