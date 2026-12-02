"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const visitor = path.join(__dirname, "..", "mathcase", "visitor");
const html = fs.readFileSync(path.join(visitor, "index.html"), "utf8");
const script = fs.readFileSync(path.join(visitor, "workbench.js"), "utf8");

test("the board may reach only the local Lean helper", () => {
  const policy = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  const connect = policy.split(";").map((part) => part.trim()).find((part) => part.startsWith("connect-src"));
  assert.equal(connect, "connect-src http://127.0.0.1:8797");
  assert.match(policy, /frame-src https:\/\/live\.lean-lang\.org/);
});

test("the helper is offered as a download next to the Lean check", () => {
  assert.ok(fs.existsSync(path.join(visitor, "lean-helper.py")));
  assert.match(html, /href="lean-helper\.py" download="mathcase-lean-helper\.py"/);
  assert.match(html, /id="pipeline-local-check"/);
  assert.match(html, /id="pipeline-lean-verdict"/);
});

test("the board sends the statement only, never Lean code", () => {
  const call = script.slice(script.indexOf('fetch(leanHelperUrl + "/check"'));
  const body = call.slice(0, call.indexOf("signal:"));
  assert.match(body, /JSON\.stringify\(\{ statement \}\)/);
  assert.doesNotMatch(body, /leanSource|source:/);
  assert.match(script, /report\.statement !== statement/);
});

test("verdicts are not stored in saved or imported case files", () => {
  assert.match(script, /const leanVerdicts = new Map\(\);/);
  assert.doesNotMatch(script, /leanCheck\s*:/);
});
