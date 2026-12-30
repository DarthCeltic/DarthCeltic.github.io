const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const read = name => fs.readFileSync(path.join(__dirname, "../mathcase", name), "utf8");
const source = read("question-page-view.js");
const site = "https://darthceltic.github.io";

function requests(href, navigator = {}, window = {}, privatePage = true) {
  const sent = [];
  vm.runInNewContext(source, {
    location: new URL(href), navigator, window,
    document: {
      documentElement: { hasAttribute: name => privatePage && name === "data-private-question-page" },
      get title() { throw Error("read page title"); },
      get referrer() { throw Error("read referrer"); },
    },
    fetch: (endpoint, options) => {
      sent.push([endpoint, JSON.parse(JSON.stringify(options))]);
      return Promise.reject(new Error("blocked by browser"));
    },
  });
  return sent;
}

test("one unnamed page view with only the fixed path, website and hostname", () => {
  for (const url of ["/mathcase/", "/mathcase/visitor/"]) {
    for (const entry of ["", "index.html"]) {
      assert.deepEqual(requests(site + url + entry), [["https://gateway.umami.is/api/send", {
        method: "POST", credentials: "omit", referrerPolicy: "no-referrer", redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "event",
          payload: { website: "f2aec7ce-4eb8-401f-857f-65e0289bf72a", hostname: "darthceltic.github.io", url },
        }),
      }]]);
    }
  }
});

test("ignore links with state, other routes, previews, copies and opt-outs", () => {
  for (const path of ["/mathcase/", "/mathcase/visitor/"]) {
    for (const suffix of ["?question=private", "index.html?x=1", "#board", "#case/9", "?", "#", "other/"]) {
      assert.deepEqual(requests(site + path + suffix), []);
    }
    for (const origin of ["http://localhost:8000", "https://example.org", "http://darthceltic.github.io"]) {
      assert.deepEqual(requests(origin + path), []);
    }
    for (const prefs of [{ globalPrivacyControl: true }, { doNotTrack: "1" }, { msDoNotTrack: "yes" }]) {
      assert.deepEqual(requests(site + path, prefs), []);
    }
    assert.deepEqual(requests(site + path, {}, { doNotTrack: "yes" }), []);
    assert.deepEqual(requests(site + path, {}, {}, false), []);
  }
  for (const path of ["/", "/mathcase/connect/", "/mathcase/visitor/lesson.html"]) {
    assert.deepEqual(requests(site + path), []);
  }
});

test("the home and board use only local scripts and permit the Umami endpoint", () => {
  for (const page of [read("index.html"), read("visitor/index.html")]) {
    assert.doesNotMatch(page, /<script[^>]+src="(?:https?:)?\/\//);
    assert.match(page, /connect-src[^;]*https:\/\/gateway\.umami\.is\/api\/send/);
  }
  assert.match(read("index.html"), /<script defer src="question-page-view\.js"><\/script>/);
  assert.match(read("visitor/index.html"), /src="\.\.\/board-view\.js/);
  assert.match(read("board-view.js"), /import\("\.\/question-page-view\.js"\)/);
});
