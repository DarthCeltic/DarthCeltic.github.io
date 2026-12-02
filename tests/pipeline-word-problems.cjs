"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function loadPipeline() {
  const source = fs.readFileSync(path.join(__dirname, "..", "mathcase", "visitor", "pipeline.js"), "utf8");
  const context = { window: {}, crypto: globalThis.crypto, TextEncoder };
  vm.createContext(context);
  vm.runInContext(source, context);
  return context.window.MathCasePipeline;
}

const pipeline = loadPipeline();

test("two trains toward each other are solved exactly with a Lean check", async () => {
  const state = await pipeline.start(
    "Train A and train B are 300 km apart and travel toward each other. Train A goes 80 km/h and train B goes 70 km/h. When and where do they meet?"
  );
  assert.equal(state.status, "READY_FOR_LEAN_CHECK");
  assert.equal(state.deterministicVerdict, "DETERMINISTIC_SOLVED");
  assert.equal(state.problemCategory, "Motion");
  assert.equal(state.formalTarget, "(80 : ℚ) * 2 + 70 * 2 = 300");
  assert.match(state.leanSource, /theorem mathcase_pipeline_claim : \(80 : ℚ\) \* 2 \+ 70 \* 2 = 300 := by\n  norm_num/);
  assert.match(state.teaching, /meet after 2 hours/);
  assert.match(state.teaching, /160 km from train A's start/);
  assert.ok(state.breakdown.some((step) => /160 \+ 140 = 300/.test(step)));
  assert.match(state.claimSha256, /^[0-9a-f]{64}$/);
});

test("fractional meeting times stay exact", async () => {
  const state = await pipeline.start("Two cars are 100 miles apart and drive toward each other at 40 mph and 35 mph. Where do they meet?");
  assert.equal(state.deterministicVerdict, "DETERMINISTIC_SOLVED");
  assert.equal(state.formalTarget, "(40 : ℚ) * (4 / 3) + 35 * (4 / 3) = 100");
  assert.match(state.teaching, /4\/3 \(about 1\.333\) hours/);
});

test("a catch-up problem uses the difference of the speeds", async () => {
  const state = await pipeline.start("A car going 90 km/h catches up with a bus going 60 km/h that is 45 km ahead of it. When does it catch up?");
  assert.equal(state.deterministicVerdict, "DETERMINISTIC_SOLVED");
  assert.equal(state.formalTarget, "(90 : ℚ) * (3 / 2) - 60 * (3 / 2) = 45");
});

test("an underspecified train problem explains what is missing instead of stopping", async () => {
  const state = await pipeline.start(
    "Train A leaves town X and train B leaves town Y, travelling a total of 940 km. Their routes intersect at the midpoint at 32 degrees, at town I. Please indicate the distances and point of collision of both trains."
  );
  assert.equal(state.status, "NEEDS_FORMALIZATION_REVIEW");
  assert.equal(state.deterministicVerdict, "NEEDS_MORE_INFORMATION");
  assert.equal(state.problemCategory, "Motion");
  assert.equal(state.formalTarget, "");
  assert.match(state.teaching, /940 km \(a distance\)/);
  assert.match(state.teaching, /32° \(an angle\)/);
  assert.match(state.teaching, /each traveler's speed/);
  assert.ok(state.breakdown.some((step) => /routes that cross/.test(step)));
  assert.ok(state.breakdown.some((step) => /Template you can fill in/.test(step)));
  assert.ok(state.aiGuidance && state.aiGuidance.mustNotDo.includes("invent missing numbers"));
});

test("mixed units are flagged instead of silently converted", async () => {
  const state = await pipeline.start("Two trains are 200 km apart and travel toward each other at 50 mph and 60 km/h.");
  assert.equal(state.deterministicVerdict, "NEEDS_MORE_INFORMATION");
  assert.match(state.teaching, /different units/);
});

test("arithmetic claims still use the exact arithmetic path", async () => {
  const state = await pipeline.start("2 + 3 = 5");
  assert.equal(state.deterministicVerdict, "DETERMINISTIC_CHECKED_TRUE");
  const other = await pipeline.start("Is every prime odd?");
  assert.equal(other.deterministicVerdict, "NOT_INTERPRETED");
  assert.ok(other.breakdown.length > 0);
});
