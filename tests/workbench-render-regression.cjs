const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(
  path.join(__dirname, "..", "mathcase", "visitor", "workbench.js"),
  "utf8",
);
const pipelineSource = fs.readFileSync(
  path.join(__dirname, "..", "mathcase", "visitor", "pipeline.js"),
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
  const window = { __MATHCASE_LAST_PIPELINE: null };
  vm.runInNewContext(pipelineSource, {
    window,
    TextEncoder,
    crypto: require("node:crypto").webcrypto,
  });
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
    questionPhotos: new Map(),
  };
  const start = source.indexOf("function renderPipeline(state) {");
  const end = source.indexOf("\nfunction closePipelineEditor", start);
  assert.ok(start >= 0 && end > start, "renderPipeline must remain a named function");
  // Include the real projection/draft helpers used by the expanded renderer.
  // Keep every checked/declined assertion below; no replacement helper stubs.
  const helpers = source.slice(source.indexOf("function sourceExplanation(state)"),
    source.indexOf("async function requestWorkedExplanation"));
  const draft = source.slice(source.indexOf("function draftNeedsCheck(item)"),
    source.indexOf("function readCase(value)"));
  const replay = source.slice(source.indexOf("function pipelineRunKey(id, run)"),
    source.indexOf("async function replayNativeReceipt"));
  // What an answer rests on, and the line the answer card builds from it.
  const basis = source.slice(source.indexOf("const restsOnStates = {"),
    source.indexOf("function checkedWithoutLeanStatement"));
  vm.runInNewContext(`${basis}\n${helpers}\n${draft}\n${replay}\n${source.slice(start, end)}\nthis.renderPipeline = renderPipeline;`, context);
  return { context, elements };
}

test("workbench renderPipeline handles checked and declined states without throwing", () => {
  const { context, elements } = renderHarness();
  assert.doesNotThrow(() => context.renderPipeline({
    claim: "What is 2 + 2?",
    status: "NATIVE_CHECKED",
    deterministicVerdict: "NATIVE_CHECKED",
    nativeReceipt: { schema: "mathcase-bounded-concrete-math-v1", receipt_sha256: "a".repeat(64) },
    checkedBy: "exact computation",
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
  assert.equal(elements["pipeline-answer-note"].textContent, "Checked: exact computation. Not checked: a Lean kernel proof for this statement yet.");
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

test("the timed line says checked only for what MathCase checked itself", () => {
  const plainNote = "Checked: exact computation. Not checked: a Lean kernel proof for this statement yet.";
  const results = [
    [null, true],
    ["exact computation", true],
    ["proved theorem", false],
    ["certified Riemann proof", false],
    ["Riemann hypothesis, proof reported by others", false],
    ["generalized Riemann hypothesis, proof reported by others", false],
    ["stated assumption", false],
    ["a value this board has never seen", false],
  ].map(([rests, plain]) => {
    const { context, elements } = renderHarness();
    context.renderPipeline({
      claim: "Is 7 prime?",
      status: "NATIVE_CHECKED",
      deterministicVerdict: "NATIVE_CHECKED",
      nativeReceipt: {
        schema: "mathcase-bounded-concrete-math-v1",
        receipt_sha256: "d".repeat(64),
        evidence: rests === null ? {} : { rests_on: rests },
      },
      checkedBy: "exact computation",
      answer: { headline: "Checked answer", rows: [] },
      questions: [],
      breakdown: ["Checked the saved result"],
      problemCategory: "Arithmetic",
      browserEngine: { status: "READY", check_ms: 2 },
    });
    return {
      rests,
      plain,
      caveated: elements["pipeline-answer-note"].textContent !== plainNote,
      line: elements["pipeline-case-meta"].textContent,
    };
  });
  // A board from before the distinction adds no caveat anywhere and says "checked" throughout.
  // One that adds any caveat must add it to every result MathCase did not check by itself.
  const distinguishes = results.some((result) => result.caveated);
  for (const { rests, plain, caveated, line } of results) {
    assert.equal(caveated, distinguishes && !plain, `answer line for ${rests}`);
    assert.match(line, caveated ? /ran this calculation in 2 ms/ : /checked this claim in 2 ms/, `timed line for ${rests}`);
  }
});

test("checked note uses plain visitor wording for checker names", () => {
  const { context, elements } = renderHarness();
  assert.doesNotThrow(() => context.renderPipeline({
    claim: "What is the derivative of x^3?",
    status: "NATIVE_CHECKED",
    deterministicVerdict: "SYMBOLIC_DERIVATIVE_VERIFIED",
    nativeReceipt: { schema: "mathcase-polynomial-symbolic-derivative-v1", receipt_sha256: "a".repeat(64) },
    checkedBy: "exact polynomial computation",
    answer: { headline: "Derivative of x^3 = 3x^2", rows: [] },
    questions: [],
    breakdown: ["Read the polynomial", "Differentiated exact coefficients"],
    problemCategory: "Calculus",
    browserEngine: { status: "READY", check_ms: 2 },
  }));
  assert.equal(elements["pipeline-answer-note"].textContent, "Checked: exact polynomial computation. Not checked: a Lean kernel proof for this statement yet.");
  assert.doesNotMatch(elements["pipeline-answer-note"].textContent, /\b[a-z]+-[a-z-]+\b/u);

  context.renderPipeline({
    claim: "What is 3/4 + 1/6?",
    status: "NATIVE_CHECKED",
    deterministicVerdict: "FRACTION_VERIFIED",
    nativeReceipt: { schema: "mathcase-rational-arithmetic-v1", receipt_sha256: "b".repeat(64) },
    checkedBy: "exact fraction arithmetic",
    answer: { headline: "3/4 + 1/6 = 11/12", rows: [] },
    questions: [],
    breakdown: ["Found a common denominator", "Added exact fractions"],
    problemCategory: "Arithmetic",
    browserEngine: { status: "READY", check_ms: 2 },
  });
  assert.equal(elements["pipeline-answer-note"].textContent, "Checked: exact fraction arithmetic. Not checked: a Lean kernel proof for this statement yet.");
});

test("saved raw checker identifiers render as plain checked labels", () => {
  const { context, elements } = renderHarness();
  const cases = [
    ["What is 2 + 2?", "bounded-concrete-math", "exact computation", "mathcase-bounded-concrete-math-v1"],
    ["What is 3/4 + 1/6?", "rational-arithmetic", "exact fraction arithmetic", "mathcase-rational-arithmetic-v1"],
  ];
  for (const [claim, checkedBy, label, schema] of cases) {
    context.renderPipeline({
      claim,
      status: "NATIVE_CHECKED",
      deterministicVerdict: "NATIVE_CHECKED",
      nativeReceipt: { schema, receipt_sha256: "c".repeat(64) },
      checkedBy,
      answer: { headline: "Checked answer", rows: [] },
      questions: [],
      breakdown: ["Checked the saved result"],
      problemCategory: "Arithmetic",
      browserEngine: { status: "READY", check_ms: 2 },
    });
    assert.equal(
      elements["pipeline-answer-note"].textContent,
      `Checked: ${label}. Not checked: a Lean kernel proof for this statement yet.`,
    );
  }
});

test("pipeline maps checker identifiers to plain labels and details", async () => {
  const cases = [
    ["bounded-concrete-math", "mathcase-bounded-concrete-math-v1", "exact computation"],
    ["rational-arithmetic", "mathcase-rational-arithmetic-v1", "exact fraction arithmetic"],
    ["polynomial-derivative", "mathcase-polynomial-derivative-v1", "exact polynomial computation"],
    ["two-traveler-motion", "mathcase-two-traveler-motion-v1", "exact motion calculation"],
  ];
  for (const [caseId, schema, label] of cases) {
    const window = { MathCasePyodide: { startPipeline: async () => ({
      data: { pipeline: {}, receipt: { schema, case_id: caseId },
        pipeline: { formalization: { native_receipt: { schema, case_id: caseId, receipt_sha256: "a".repeat(64) }, native_case_id: caseId } } },
      browser_engine: { status: "READY" },
    }) } };
    vm.runInNewContext(pipelineSource, { window, TextEncoder, crypto: require("node:crypto").webcrypto });
    const state = await window.MathCasePipeline.start("Is 91 prime?");
    assert.equal(state.checkedBy, label);
    assert.equal(Array.from(state.answer.rows.at(-1)).join("|"), `Method|${label}`);
    assert.doesNotMatch(`${state.checkedBy} ${state.answer.rows.flat().join(" ")}`, /\b[a-z]+-[a-z-]+\b/u);
  }
});

test("visitor checker label map covers known and unknown identifier forms", () => {
  const window = {};
  vm.runInNewContext(pipelineSource, { window, TextEncoder, crypto: require("node:crypto").webcrypto });
  const examples = [];
  const known = [
    ["bounded-concrete-math", "exact computation"],
    ["rational-arithmetic", "exact fraction arithmetic"],
    ["polynomial-derivative", "exact polynomial computation"],
    ["two-traveler-motion", "exact motion calculation"],
  ];
  for (const [identifier, label] of known) {
    examples.push(
      [identifier, label],
      [`${identifier}-v2`, label],
      [`mathcase-${identifier}`, label],
      [`mathcase-${identifier}-v2`, label],
      [label, label],
    );
  }
  examples.push(
    ["future-checker", "exact computation"],
    ["mathcase-future-checker-v3", "exact computation"],
    ["typed connector", "exact computation"],
    ["", "exact computation"],
  );
  for (const [identifier, label] of examples) {
    assert.equal(window.MathCasePipeline.checkerLabel(identifier), label);
    assert.doesNotMatch(label, /\b[a-z]+-[a-z-]+\b/u);
  }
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
