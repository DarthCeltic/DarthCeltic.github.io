"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const test = require("node:test");

const ROOT = path.resolve(__dirname, "..");
const page = fs.readFileSync(path.join(ROOT, "mathcase", "connect", "index.html"), "utf8");
const home = fs.readFileSync(path.join(ROOT, "mathcase", "index.html"), "utf8");
const map = JSON.parse(fs.readFileSync(path.join(ROOT, "mathcase", "coverage-map.json"), "utf8"));

function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("'", "&#x27;")
    .replaceAll('"', "&quot;");
}

function visitorText(value) {
  const protectedTokens = [];
  let text = String(value);
  const setForm = /^kind=([^,]+), problem='(.*?)', answer='(.*)'$/.exec(text);
  if (setForm) text = `${setForm[1]}: ${setForm[2]} → ${setForm[3]}`;
  text = text
    .replace("ordered provider-free session records linked to checked checker receipts", "ordered session records linked to checked receipts")
    .replace("ordered provider-free session records linked to replayed checker receipts", "ordered session records linked to checked receipts")
    .replace(/\b[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)+\b/g, (token) => {
      const marker = `\u0000${protectedTokens.length}\u0000`;
      protectedTokens.push([marker, token]);
      return marker;
    })
    .replaceAll("provider-free", "without an AI service")
    .replaceAll("provider", "AI service")
    .replaceAll("replayable receipt", "receipt you can check again")
    .replaceAll("receipt replay", "receipt check")
    .replaceAll("replayed", "checked")
    .replaceAll("replay", "check again")
    .replace(/\bbounded\b(?!-)/g, "finite")
    .replaceAll("typed", "set-form")
    .replaceAll("pinned", "recorded")
    .replaceAll("deterministic", "exact")
    .replaceAll("artifact", "record")
    .replaceAll("canonical", "standard form")
    .replaceAll("surface", "page")
    .replaceAll("slice", "part")
    .replaceAll("boundary", "limit")
    .replace("ordered without an AI service session records linked to checked checker receipts", "ordered session records linked to checked receipts")
    .replace("check agained", "checked")
    .replace(/\s+/g, " ");
  for (const [marker, token] of protectedTokens) text = text.replaceAll(marker, token);
  return text;
}

test("structured connect door is generated from the pinned coverage map", () => {
  const output = execFileSync("python", ["scripts/build_structured_door.py", "--check"], { cwd: ROOT, encoding: "utf8" });
  assert.match(output, /PASS_STRUCTURED_DOOR/);
  assert.match(page, /id="structured-door-title"/);
  assert.match(page, new RegExp(map.source_revision.slice(0, 8)));
  if (map.bundle_version) assert.ok(page.includes(`version in that source: <code>${map.bundle_version}</code>`), "connect page shows the source version");
  for (const state of ["answers", "checked_structured_not_plain", "recognised_not_yet_checkable", "not_yet"]) {
    assert.doesNotMatch(page, new RegExp(`>${state}<`), `internal state ${state} is visible`);
  }
  for (const entry of map.data.entries) {
    assert.ok(page.includes(`>${escapeHtml(entry.kind)}<`), `missing kind ${entry.kind}`);
    assert.ok(page.includes(escapeHtml(visitorText(entry.checked_by))), `missing checker text for ${entry.kind}`);
    for (const example of entry.examples) {
      const escaped = escapeHtml(visitorText(example));
      assert.ok(page.includes(escaped), `missing example ${example}`);
    }
  }
  const complex = map.data.entries.find((entry) => entry.kind === "exact complex arithmetic");
  assert.ok(complex, "complex arithmetic coverage row is present");
  assert.ok(page.includes(escapeHtml(visitorText(complex.examples[2]))), "complex division example matches pinned map");
});

test("structured door separates kinds from visitor labels and restores the privacy boundary", () => {
  const css = fs.readFileSync(path.join(ROOT, "mathcase", "connect", "connect.css"), "utf8");
  assert.match(css, /\.structured-door-state\s*\{/);
  assert.match(page, /<h2 id="structured-door-title">Everything MathCase can check<\/h2>/);
  assert.match(page, /Each row says how to ask: in plain words/);
  assert.match(page, /This is a free public preview\. Do not send anything private\./);
  assert.doesNotMatch(page, />finite primality</);
  assert.doesNotMatch(page, /finite-concrete-math/);
  assert.match(page, />bounded primality</);
  assert.match(page, /bounded-concrete-math/);
});
test("first screen has one plain description and two primary actions", () => {
  const hero = home.split('<section class="sc-hero"', 2)[1].split("</section>", 1)[0];
  const actions = hero.split('<div class="sc-actions">', 2)[1].split("</div>", 1)[0];
  assert.match(hero, /Ask a math question in plain words; MathCase gives you the answer and shows how it was worked out/);
  assert.match(actions, /href="visitor\/\#board"/);
  assert.match(actions, /href="connect\/"/);
  assert.doesNotMatch(actions, /href="results-index\.html/);
  assert.doesNotMatch(actions, /href="scoreboard\.html/);
});
