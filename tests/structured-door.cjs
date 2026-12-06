"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const test = require("node:test");

const ROOT = path.resolve(__dirname, "..");
const page = fs.readFileSync(path.join(ROOT, "mathcase", "connect", "index.html"), "utf8");
const home = fs.readFileSync(path.join(ROOT, "mathcase", "index.html"), "utf8");
const tools = fs.readFileSync(path.join(ROOT, "mathcase", "tools.html"), "utf8");
const map = JSON.parse(fs.readFileSync(path.join(ROOT, "mathcase", "coverage-map.json"), "utf8"));

test("structured connect door is generated from the pinned coverage map", () => {
  const output = execFileSync("python", ["scripts/build_structured_door.py", "--check"], { cwd: ROOT, encoding: "utf8" });
  assert.match(output, /PASS_STRUCTURED_DOOR/);
  assert.match(page, /id="structured-door-title"/);
  assert.match(page, new RegExp(map.source_revision));
  for (const entry of map.data.entries) {
    assert.ok(page.includes(`>${entry.kind}<`), `missing kind ${entry.kind}`);
    assert.ok(page.includes(entry.checked_by), `missing checker boundary for ${entry.kind}`);
    for (const example of entry.examples) {
      const escaped = example.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
      assert.ok(page.includes(escaped), `missing example ${example}`);
    }
  }
});

test("first screen has one plain description and two primary actions", () => {
  const hero = home.split('<section class="sc-hero"', 2)[1].split("</section>", 1)[0];
  const actions = hero.split('<div class="sc-actions">', 2)[1].split("</div>", 1)[0];
  assert.match(hero, /MathCase checks a math question with exact arithmetic/);
  assert.match(actions, /href="visitor\/\#board"/);
  assert.match(actions, /href="connect\/"/);
  assert.doesNotMatch(actions, /href="results-index\.html/);
  assert.doesNotMatch(actions, /href="scoreboard\.html/);
});

test("tools page reports the pinned source tool count", () => {
  assert.match(tools, /<strong>18 MCP tools<\/strong>/);
});
