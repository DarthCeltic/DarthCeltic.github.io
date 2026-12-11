const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(
  path.join(__dirname, "..", "mathcase", "visitor", "workbench.js"),
  "utf8",
);

function makeNode() {
  return {
    hidden: false,
    open: false,
    value: "",
    textContent: "",
    classList: { toggle() {} },
    children: [],
    replaceChildren(...children) {
      this.children = children;
      this.textContent = children.map((child) => child.textContent || "").join("\n");
    },
    setAttribute() {},
    focus() {},
  };
}

function renderHarness() {
  const ids = [
    "pipeline-result", "pipeline-status", "pipeline-claim", "pipeline-answer-headline",
    "pipeline-answer-note", "pipeline-answer-help", "pipeline-related", "pipeline-answer-rows",
    "pipeline-answer-details", "pipeline-case-meta", "pipeline-answer-actions", "pipeline-answer-check",
    "pipeline-answer-check-hint", "pipeline-questions", "pipeline-questions-box", "pipeline-category",
    "pipeline-stage", "pipeline-verdict", "pipeline-teaching", "pipeline-claim-hash", "pipeline-target",
    "pipeline-source", "pipeline-lean-details", "pipeline-breakdown", "pipeline-ai-guidance",
    "pipeline-events", "pipeline-local-status",
  ];
  const elements = Object.fromEntries(ids.map((id) => [id, makeNode()]));
  const document = { createElement: makeNode, activeElement: null };
  const window = {
    __MATHCASE_LAST_PIPELINE: null,
    MathCasePipeline: { topicFromClaim: () => ({}) },
  };
  const context = {
    elements,
    document,
    window,
    location: { pathname: "/mathcase/visitor/" },
    closePipelineEditor() {},
    active: () => null,
    leanHelperRemembered: () => false,
    renderLeanVerdict() {},
    checkWithLocalLean() {},
    leanCheckRunning: null,
    MathCaseFractionReceipt: {},
  };
  const start = source.indexOf("function renderPipeline(state) {");
  const end = source.indexOf("\nfunction closePipelineEditor", start);
  assert.ok(start >= 0 && end > start, "renderPipeline must remain a named function");
  vm.runInNewContext(`${source.slice(start, end)}\nthis.renderPipeline = renderPipeline;`, context);
  return { context, elements };
}

test("workbench renderPipeline handles checked and declined states without throwing", () => {
  const { context, elements } = renderHarness();
  assert.doesNotThrow(() => context.renderPipeline({
    claim: "What is 2 + 2?",
    status: "NATIVE_CHECKED",
    deterministicVerdict: "NATIVE_CHECKED",
    nativeReceipt: { schema: "mathcase-bounded-concrete-math-v1", receipt_sha256: "a".repeat(64) },
    checkedBy: "bounded-concrete-math",
    answer: { headline: "2 + 2 = 4", rows: [["Result", "4"]] },
    questions: [],
    breakdown: ["Read the exact arithmetic", "Replayed the receipt"],
    problemCategory: "Arithmetic",
    problemSubcategory: "whole numbers",
    teaching: "Exact arithmetic was checked.",
    claimSha256: "b".repeat(64),
    events: [],
    browserEngine: { status: "READY", check_ms: 2 },
  }));
  assert.equal(elements["pipeline-answer-headline"].textContent, "2 + 2 = 4");
  assert.equal(elements["pipeline-answer-note"].textContent, "Checked: bounded-concrete-math. Not checked: a Lean kernel proof for this statement yet.");
  assert.doesNotThrow(() => context.renderPipeline({
    claim: "What is the derivative of x^3?",
    status: "NEEDS_FORMALIZATION_REVIEW",
    deterministicVerdict: "NOT_INTERPRETED",
    answer: { headline: "Calculus needs one missing choice", rows: [] },
    questions: ["Which point should I use?"],
    breakdown: ["The wording needs one missing choice"],
    teaching: "I found the polynomial-derivative checker.",
    problemCategory: "Calculus",
    claimSha256: "c".repeat(64),
    events: [],
    browserEngine: { status: "READY", check_ms: 2 },
  }));
  assert.equal(elements["pipeline-answer-headline"].textContent, "Calculus needs one missing choice");
  assert.equal(elements["pipeline-answer-note"].textContent, "I found the polynomial-derivative checker.");
  assert.equal(elements["pipeline-answer-help"].textContent, "");
  assert.equal(elements["pipeline-answer-help"].hidden, true);
  assert.notEqual(elements["pipeline-breakdown"].textContent, "");
});

test("checked note names the checker for non-arithmetic receipts", () => {
  const { context, elements } = renderHarness();
  assert.doesNotThrow(() => context.renderPipeline({
    claim: "What is the derivative of x^3?",
    status: "NATIVE_CHECKED",
    deterministicVerdict: "SYMBOLIC_DERIVATIVE_VERIFIED",
    nativeReceipt: { schema: "mathcase-polynomial-symbolic-derivative-v1", receipt_sha256: "a".repeat(64) },
    checkedBy: "polynomial-derivative",
    answer: { headline: "Derivative of x^3 = 3x^2", rows: [] },
    questions: [],
    breakdown: ["Read the polynomial", "Differentiated exact coefficients"],
    problemCategory: "Calculus",
    browserEngine: { status: "READY", check_ms: 2 },
  }));
  assert.equal(elements["pipeline-answer-note"].textContent, "Checked: polynomial-derivative. Not checked: a Lean kernel proof for this statement yet.");
});

test("real engine decline categories keep unmatched and recognised wording distinct", () => {
  const { context, elements } = renderHarness();
  // These fields mirror the Python engine projection consumed by pipeline.js;
  // the browser must not infer a category or rewrite its teaching text.
  context.renderPipeline({
    claim: "What is 12 squared?",
    status: "NEEDS_FORMALIZATION_REVIEW",
    deterministicVerdict: "NOT_INTERPRETED",
    answer: { headline: "Needs your interpretation", rows: [] },
    questions: [],
    teaching: "Use formal kind='evaluate' with problem and answer.",
    breakdown: [],
    problemCategory: "unmatched question",
    claimSha256: "d".repeat(64),
    events: [],
    browserEngine: { status: "READY" },
  });
  assert.equal(elements["pipeline-answer-headline"].textContent, "I can't check this one yet");
  assert.doesNotMatch(elements["pipeline-answer-help"].textContent, /kind=|interpretation/);
  assert.equal(elements["pipeline-answer-help"].textContent, 'Try: "What is 12 × 12?" or "Is 91 prime?"');

  context.renderPipeline({
    claim: "Is every even number greater than 2 the sum of two primes?",
    status: "NEEDS_FORMALIZATION_REVIEW",
    deterministicVerdict: "NOT_INTERPRETED",
    answer: { headline: "Goldbach's conjecture remains open", rows: [] },
    questions: ["Try a bounded search up to N."],
    teaching: "A bounded search is evidence up to N, not a proof.",
    breakdown: ["No universal proof was run."],
    problemCategory: "number theory",
    claimSha256: "e".repeat(64),
    events: [],
    browserEngine: { status: "READY" },
  });
  assert.equal(elements["pipeline-answer-headline"].textContent, "Goldbach's conjecture remains open");
  assert.equal(elements["pipeline-answer-note"].textContent, "A bounded search is evidence up to N, not a proof.");
  assert.equal(elements["pipeline-answer-help"].hidden, true);

  context.renderPipeline({
    claim: "I need 37 kits and packs come in 6, how many packs?",
    status: "NEEDS_FORMALIZATION_REVIEW",
    deterministicVerdict: "NOT_INTERPRETED",
    answer: { headline: "The kits question needs one missing input", rows: [] },
    questions: ["How many kits are already on hand?"],
    teaching: "I recognised a word problem but cannot check it without the on-hand count.",
    breakdown: ["The target and pack size were read."],
    problemCategory: "word problems",
    claimSha256: "f".repeat(64),
    events: [],
    browserEngine: { status: "READY" },
  });
  assert.equal(elements["pipeline-answer-headline"].textContent, "The kits question needs one missing input");
  assert.equal(elements["pipeline-answer-note"].textContent, "I recognised a word problem but cannot check it without the on-hand count.");
  assert.equal(elements["pipeline-answer-help"].hidden, true);
});

test("a decline sentence is not repeated in the answer note", () => {
  const { context, elements } = renderHarness();
  const sentence = "I could not identify the mathematical kind and exact result from this wording, so I did not run a checker.";
  context.renderPipeline({
    claim: "Is every even number from 4 to 100 a sum of two primes?",
    status: "NEEDS_FORMALIZATION_REVIEW",
    deterministicVerdict: "NOT_INTERPRETED",
    answer: { headline: sentence, rows: [] },
    teaching: sentence,
    breakdown: [sentence],
    problemCategory: "number theory",
    claimSha256: "g".repeat(64),
    events: [],
    browserEngine: { status: "READY" },
  });
  assert.equal(elements["pipeline-answer-headline"].textContent, sentence);
  assert.equal(elements["pipeline-answer-note"].textContent, "");
});
