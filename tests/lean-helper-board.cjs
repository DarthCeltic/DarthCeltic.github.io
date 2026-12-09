"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { createHash } = require("node:crypto");

const visitor = path.join(__dirname, "..", "mathcase", "visitor");
const html = fs.readFileSync(path.join(visitor, "index.html"), "utf8");
const script = fs.readFileSync(path.join(visitor, "workbench.js"), "utf8");

test("the board reaches the local helper, analytics, and pinned browser checker sources", () => {
  const policy = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  const connect = policy.split(";").map((part) => part.trim()).find((part) => part.startsWith("connect-src"));
  assert.equal(connect, "connect-src 'self' http://127.0.0.1:8797 https://cloudflareinsights.com/cdn-cgi/rum https://gateway.umami.is/api/send https://cdn.jsdelivr.net https://raw.githubusercontent.com https://mathcase-mcp.onrender.com");
  assert.match(policy, /frame-src https:\/\/live\.lean-lang\.org/);
});

test("the helper is offered as a download next to the Lean check", () => {
  assert.ok(fs.existsSync(path.join(visitor, "lean-helper.py")));
  assert.match(html, /href="lean-helper\.py" download="mathcase-lean-helper\.py"/);
  assert.match(html, /id="pipeline-local-check"/);
  assert.match(html, /id="pipeline-lean-verdict"/);
  assert.match(html, /id="download-lean-check"/);
  assert.match(html, /python mathcase-lean-helper\.py --project \.<\/code>/);
});

test("the board sends the statement only, never Lean code", () => {
  const call = script.slice(script.indexOf('fetch(leanHelperUrl + "/check"'));
  const body = call.slice(0, call.indexOf("signal:"));
  assert.match(body, /JSON\.stringify\(\{ statement \}\)/);
  assert.doesNotMatch(body, /leanSource|source:/);
  assert.match(script, /report\.statement !== statement/);
});

test("opening a saved case cannot set a live Lean verdict", () => {
  assert.match(script, /const leanVerdicts = new Map\(\);/);
  assert.equal([...script.matchAll(/leanVerdicts\.set\(/g)].length, 1);
  assert.doesNotMatch(script.slice(script.indexOf('elements["import-case"].addEventListener')), /local_lean_check/);
});

test("download binds the actual source and the proved negation", async () => {
  const digest = (value) => createHash("sha256").update(value, "utf8").digest("hex");
  const context = { window: { MathCasePipeline: { digest } } };
  const start = script.indexOf("function acceptedLeanRun(");
  const end = script.indexOf("function leanHelperRemembered(", start);
  vm.runInNewContext(script.slice(start, end), context);
  const statement = "(2 + 3 : Nat) = 6";
  const state = { claim: "Is 2 + 3 = 6?", formalTarget: statement, questions: ["Do you mean natural numbers?"] };
  const provedTarget = `¬ (${statement})`;
  const source = `import Mathlib\n\ntheorem mathcase_pipeline_claim : ${provedTarget} := by\n  norm_num\n`;
  const run = {
    statement: provedTarget, source, sourceSha256: digest(source),
    accepted: true, exitCode: 0, axioms: [], output: "axiom report"
  };
  const report = {
    statement, statementSha256: digest(statement), verdict: "LEAN_DISPROVED",
    leanVersion: "Lean 4.33.1", negation: run
  };
  const packet = await context.leanCheckPacket(state, report);
  assert.equal(packet.schema_version, "mathcase-visitor-case-v2");
  assert.equal(packet.formal_target, provedTarget);
  assert.equal(packet.statement, state.claim);
  assert.equal(packet.source, source);
  assert.equal(packet.local_lean_check.proposed_target, statement);
  assert.equal(packet.receipt, null);
  await assert.rejects(context.leanCheckPacket(state, { ...report, negation: { ...run, source: source + "\n" } }), /source or proposition/);
  await assert.rejects(context.leanCheckPacket(state, { ...report, negation: { ...run, axioms: ["sorryAx"] } }), /source or proposition/);
});
