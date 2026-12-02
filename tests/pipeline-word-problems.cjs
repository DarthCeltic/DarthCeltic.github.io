"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function loadPipeline() {
  const source = fs.readFileSync(path.join(__dirname, "..", "mathcase", "visitor", "pipeline.js"), "utf8");
  const context = { window: { MathCaseFractionReceipt: require("../mathcase/visitor/fraction-receipt.js") }, crypto: globalThis.crypto, TextEncoder };
  vm.createContext(context);
  vm.runInContext(source, context);
  return context.window.MathCasePipeline;
}

const pipeline = loadPipeline();

test("review topics distinguish integral lattices and the Riemann zeta function without a verdict", async () => {
  const examples = [
    ["All nontrivial zeros of the Riemann zeta function have real part equal to 1/2.", "Number theory"],
    ["Is there a quantum algorithm for integral and module lattice problems?", "Lattice mathematics"],
    ["Does a lattice-based construction have this property?", "Lattice mathematics"],
  ];
  for (const [claim, category] of examples) {
    const review = await pipeline.start(claim);
    assert.equal(pipeline.topicFromClaim(claim).problemCategory, category);
    assert.equal(review.problemCategory, category);
    assert.equal(review.deterministicVerdict, "NOT_INTERPRETED");
    assert.equal(review.formalTarget, "");
  }
  assert.equal(pipeline.topicFromClaim("Can this definite integral be evaluated?").problemCategory, "Calculus");
  assert.equal(pipeline.topicFromClaim("What is 2 + 2?").problemCategory, "Arithmetic");
  assert.equal(pipeline.topicFromClaim("What happens here?").problemCategory, undefined);
});

test("ordinary questions produce exact answers, worked routes, or a specific clarification", async () => {
  const prime = await pipeline.start("Is 91 prime?");
  assert.equal(prime.deterministicVerdict, "NOT_PRIME");
  assert.match(prime.teaching, /7 × 13/);
  assert.equal((await pipeline.start("Is 97 prime?")).deterministicVerdict, "PRIME");
  const lesson = await pipeline.start("Every prime that divides n² divides n.");
  assert.equal(lesson.related, "prime");
  const fractions = await pipeline.start("Is 4/21 equal to 1/6 + 1/63 + 1/126?");
  assert.equal(fractions.fractionReceipt.verdict, "IDENTITY_VERIFIED");
  const speed = await pipeline.start("A train travels 60 miles in 1.5 hours. What is its average speed?");
  assert.match(speed.answer.headline, /40 mph/);
  assert.equal((await pipeline.start("What is 2 + 2?")).answer.headline, "4");
  assert.equal((await pipeline.start("Calculate 0 + 0")).answer.headline, "0");
  assert.equal((await pipeline.start("2 + 2 = 4")).answer.headline, "True");
  const unknown = await pipeline.start("My number is 91 and I have 4 shells");
  assert.match(unknown.answer.rows[0][1], /91; 4/);
});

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

test("crossing routes use the midpoint, convert miles exactly, and compare arrival times", async () => {
  const state = await pipeline.start(
    "If train a leaves city x at 26.66 mph, and travels the length of its route a total of 785 km, and train b leaves city y at 32.44 mph, and intersects the route of train a, while traveling a total of 940 km. The degree at which they intersect is the midpoint and it is represented at 32 degrees. The intersection is town l. Please indicate the distances and point of collision of both trains"
  );
  assert.equal(state.status, "READY_FOR_LEAN_CHECK");
  assert.equal(state.deterministicVerdict, "DETERMINISTIC_SOLVED");
  assert.equal(state.problemSubcategory, "rate, distance, time · crossing routes");
  assert.equal(state.formalTarget, "(470 : ℚ) / ((811 / 25) * (25146 / 15625)) < (785 / 2) / ((1333 / 50) * (25146 / 15625))");
  assert.match(state.teaching, /do not collide if they leave at the same time/);
  assert.match(state.teaching, /Train B reaches town I after about 9 h 0 min; train A needs about 9 h 9 min/);
  assert.match(state.teaching, /about 6\.24 km short of town I/);
  assert.ok(state.breakdown.some((step) => /26\.66 mph = 42\.905 km\/h/.test(step)));
});

test("crossing trains that arrive together collide at the crossing", async () => {
  const state = await pipeline.start(
    "Train A travels at 60 km/h on a 240 km route and train B travels at 30 km/h on a 120 km route. Their routes intersect at the midpoint of each route. Where do they collide?"
  );
  assert.equal(state.deterministicVerdict, "DETERMINISTIC_SOLVED");
  assert.equal(state.formalTarget, "(120 : ℚ) / (60 * 1) = 60 / (30 * 1)");
  assert.match(state.teaching, /collide there/);
});
