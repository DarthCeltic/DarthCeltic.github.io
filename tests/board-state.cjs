const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "../mathcase");
const read = file => fs.readFileSync(path.join(root, file), "utf8");

function mountBoard(storage) {
  const documentElement = { dataset: {} };
  const switchGroup = { hidden: true };
  const windowEvents = {};
  const buttons = ["chalkboard", "whiteboard"].map(mode => ({
    dataset: { boardMode: mode },
    setAttribute(name, value) { this[name] = value; },
    addEventListener(name, callback) { this[name] = callback; },
  }));
  vm.runInNewContext(read("board-view.js"), {
    document: {
      documentElement,
      querySelectorAll: selector => selector === "[data-board-mode]" ? buttons : [switchGroup],
    },
    localStorage: storage,
    window: { addEventListener: (name, callback) => { windowEvents[name] = callback; } },
  });
  return { documentElement, switchGroup, buttons, windowEvents };
}

test("board appearance defaults to chalkboard and synchronizes across pages", () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) };
  const desk = mountBoard(storage);
  assert.equal(desk.switchGroup.hidden, false);
  assert.equal(desk.documentElement.dataset.boardView, "chalkboard");
  desk.buttons[1].click();
  assert.equal(desk.buttons[1]["aria-pressed"], "true");
  const reader = mountBoard(storage);
  assert.equal(reader.documentElement.dataset.boardView, "whiteboard");
  reader.buttons[0].click();
  desk.windowEvents.storage({ key: "mathcase.board-view.v1" });
  assert.equal(desk.buttons[0]["aria-pressed"], "true");
  assert.equal(desk.buttons[1]["aria-pressed"], "false");
});

test("the top-level math routes point to the existing claim board", () => {
  const visitor = read("visitor/index.html");
  assert.match(visitor, /<article[^>]+id="board"/);
  assert.match(visitor, /id="working-notes"/);
  for (const file of ["index.html", "tools.html", "results-index.html", "reader.html", "about.html", "roadmap.html", "api/index.html"]) {
    const nav = /<nav\b[^>]*aria-label="(?:Main|Site) navigation"[^>]*>([\s\S]*?)<\/nav>/.exec(read(file));
    assert.ok(nav, file);
    assert.match(nav[1], /<a[^>]+href="(?:\/mathcase\/)?visitor\/#board">Your board<\/a>/);
  }
});
