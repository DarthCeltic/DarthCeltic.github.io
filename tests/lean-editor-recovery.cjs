const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../mathcase");
const html = fs.readFileSync(path.join(root, "visitor/index.html"), "utf8");
const js = fs.readFileSync(path.join(root, "visitor/workbench.js"), "utf8");
const css = fs.readFileSync(path.join(root, "visitor/workbench.css"), "utf8");
const draft = require(path.join(root, "visitor/lean-draft.js"));

test("plain-language intake makes the human review boundary explicit", () => {
  assert.match(html, /Three steps to a checked claim/);
  assert.match(html, /Run the check and save the receipt/);
  assert.match(html, /What the board has recorded/);
  assert.match(html, /id="claim-review-text"/);
  assert.match(html, /id="add-claim-outline"[^>]*>Add a claim outline/);
  assert.match(html, /objects, what you are allowed to assume, and the result you want to prove/);
  assert.ok(js.includes('const outline = "I want to prove a statement about [objects].\\nAssumptions: [what is given].\\nConclusion: [what should follow].";'));
  assert.match(js, /const existing = elements\.statement\.value\.trimEnd\(\);[\s\S]*existing \? existing \+ "\\n\\n" \+ outline : outline/);
  assert.match(js, /elements\.statement\.dispatchEvent\(new Event\("input", \{ bubbles: true \}\)\)/);
  const prompt = draft.buildFormalizationPrompt({
    title: "A small claim",
    statement: "Every even number has an even half.",
    source: "theorem example : True := by trivial"
  });
  assert.match(prompt, /This is a proposal, not a verified translation/);
  assert.match(prompt, /Do not silently change the claim or invent assumptions/);
  assert.match(prompt, /The returned code is only a draft/);
  assert.match(prompt, /do not use sorry, admit, or new axioms/);
});

test("the proof editor stays embedded and offers a same-draft recovery tab", () => {
  assert.match(html, /<details id="live-panel"[^>]*hidden>\s*<summary>Lean editor<\/summary>/);
  assert.match(html, /id="run-lean"[^>]*>Open Lean editor below/);
  assert.match(html, /id="retry-lean"[^>]*>Reload from this draft/);
  assert.match(html, /id="open-lean-tab"[^>]*>Open this draft in a new tab/);
  assert.match(html, /id="live-connection-status"[^>]*aria-live="polite"/);
  assert.match(html, /The online editor’s output is not saved here/);
  assert.match(html, /import a receipt from the local check to record the result/);
  assert.match(js, /frame\.src = url/);
  assert.match(js, /elements\["run-lean"\]\.addEventListener\("click",[\s\S]*?loadEditor\("draft"\)/);
  assert.match(js, /elements\["retry-lean"\][\s\S]*?loadEditor\(elements\["lean-editor-source"\]\.value, true\)/);
  assert.match(js, /This is your claim as written\. MathCase has not translated or proved it/);
  assert.match(js, /window\.open\(editorUrl\(item\), "_blank", "noopener,noreferrer"\)/);
  assert.match(css, /\.live-head \.run-actions\s*\{[^}]*width:\s*100%;[^}]*max-width:\s*100%;[^}]*\}/);
});

test("the error advice offers recovery without claiming to read the hosted editor state", () => {
  assert.match(html, /“No connection to Lean”/);
  assert.match(html, /“Updating…” does not finish/);
  assert.match(html, /Lean has not checked your proof/);
  assert.match(html, /try the fixed local check below/);
  assert.doesNotMatch(js, /contentWindow\.document/);
});

function loadClaimReview() {
  const vm = require("node:vm");
  const pick = (start, end) => {
    const from = js.indexOf(start);
    const to = js.indexOf(end, from);
    assert.ok(from >= 0 && to > from, `missing ${start}`);
    return js.slice(from, to);
  };
  const code = [
    pick("function draftNeedsCheck(", "function readCase("),
    pick("function validLeanName(", "function updateClaimReview("),
    "({ claimReviewView, claimReviewState, receiptSnapshot, sidebarGroups, sidebarChip, savedByEarlierVersion, earlierVersionNote })"
  ].join("\n");
  return vm.runInNewContext(code, {});
}

const typedClaim = { id: "c1", source: "theorem t : True := trivial", statement: "If a prime divides n², it divides n.", formalTarget: "", theoremName: "", receipt: null, pipeline: null };
const answeredClaim = {
  statement: "What is 60 * (6/5) + 40 * (6/5)?",
  formalTarget: "(60 : ℚ) * (6 / 5) + 40 * (6 / 5) = 120",
  theoremName: "mathcase_pipeline_claim",
  receipt: null,
  pipeline: { formalTarget: "(60 : ℚ) * (6 / 5) + 40 * (6 / 5) = 120", deterministicVerdict: "NATIVE_CHECKED" }
};
const R = (status, extra = {}) => ({ status, source_sha256: "ab".repeat(32), scope: "target_and_axioms", ...extra });
const acceptedClaim = { id: "c1", source: "theorem t : True := trivial", ...answeredClaim, receipt: R("target_accepted") };

test("the board's state card says what happened: typed claim, answered by exact arithmetic, accepted by Lean", () => {
  const { claimReviewView, receiptSnapshot } = loadClaimReview();

  const typed = claimReviewView(typedClaim);
  assert.equal(typed.state, "written");
  assert.equal(typed.sentence, "This is your claim as written. MathCase has not translated or proved it.");
  assert.ok(typed.checks.some(line => /No exact Lean target has been supplied yet/.test(line)));
  assert.ok(!typed.checks.some(line => /target is present|Lean accepted/.test(line)));

  const answered = claimReviewView(answeredClaim);
  assert.equal(answered.state, "answered");
  assert.equal(answered.sentence, "MathCase answered this with exact arithmetic and wrote the Lean statement below. No Lean checker has accepted that statement yet.");
  assert.ok(answered.checks.some(line => /An exact Lean target is present, but it is not recorded as Lean-accepted yet/.test(line)));
  assert.ok(!answered.checks.some(line => /No exact Lean target has been supplied|saved receipt says Lean accepted/.test(line)));
  assert.ok(!/has not translated or proved/.test(answered.sentence));

  const accepted = claimReviewView(acceptedClaim, receiptSnapshot(acceptedClaim));
  assert.equal(accepted.state, "accepted");
  assert.equal(accepted.sentence, "Lean accepted a proof of this statement.");
  assert.ok(accepted.checks.some(line => /A saved receipt says Lean accepted the named theorem/.test(line)));
  assert.ok(!accepted.checks.some(line => /not recorded as Lean-accepted|No exact Lean target/.test(line)));
});

const T = "(60 : ℚ) * (6 / 5) + 40 * (6 / 5) = 120";
const own = { id: "c1", source: "theorem t : True := trivial", statement: "Every even number has an even half.", formalTarget: "∀ n : Nat, Even n → Even (n / 2)", theoremName: "half_even", receipt: null, pipeline: null };
// What the board stores for an exact-checker answer with no Lean statement, read from real runs of the
// questions named in each test: nativeReceipt set, formalTarget empty, checkedBy and verdict from the
// checker, and for the number-theory answers nativeReceipt.evidence.rests_on.
const checkedClaim = (claim, verdict = "CONCRETE_COMPUTED", checker = "bounded-concrete-math", rests = null) => ({
  id: "c1", source: "", statement: claim, formalTarget: "", theoremName: "", receipt: null,
  pipeline: {
    claim, receipt: false, deterministicVerdict: verdict, formalTarget: "", checkedBy: checker,
    nativeReceipt: { receipt_sha256: "ab".repeat(32), ...(rests ? { evidence: { rests_on: rests } } : {}) }
  }
});
const CHECKED_SENTENCE = "MathCase checked this by exact computation. No Lean statement was written for it, so Lean has not checked it.";
const CITED_SENTENCE = "MathCase answered this using a cited result, named in the answer. No Lean statement was written for it, so Lean has not checked it.";
const ASSUMED_SENTENCE = "MathCase answered this under an assumption stated in the answer. No Lean statement was written for it, so Lean has not checked it.";
const citedClaim = (claim) => checkedClaim(claim, "CONCRETE_COMPUTED", "bounded-concrete-math", "proved theorem");
const declinedRun = { claim: "Goldbach from 4 to 100", nativeReceipt: null, receipt: false, deterministicVerdict: "NOT_INTERPRETED", formalTarget: "" };

const states = [
  ["empty", { ...typedClaim, statement: "  " }, "Write your claim in plain words first. It stays a draft until Lean has checked it."],
  ["written", typedClaim, "This is your claim as written. MathCase has not translated or proved it."],
  // No rests_on, a named checker with a checked verdict.
  ["checked", checkedClaim("Is 91 prime?"), CHECKED_SENTENCE],
  ["checked", checkedClaim("What is 3/4 + 1/6?", "DETERMINISTIC_CHECKED_TRUE", "rational-arithmetic"), CHECKED_SENTENCE],
  ["checked", checkedClaim("What is 15% of 80?"), CHECKED_SENTENCE],
  ["checked", checkedClaim("Solve 2x + 3 = 11", "EXACT_RATIONAL_SOLUTIONS", "quadratic-rational-roots"), CHECKED_SENTENCE],
  ["checked", checkedClaim("What is the area of a circle with radius 3?"), CHECKED_SENTENCE],
  // rests_on as the engine writes it (checked in the board: 2^127 - 1, primes below 1000, 10^100 + 1).
  ["checked", checkedClaim("How many primes are below 100?", "CONCRETE_COMPUTED", "bounded-concrete-math", "exact computation"), CHECKED_SENTENCE],
  ["checked", checkedClaim("Is 2^127 - 1 prime?", "CONCRETE_COMPUTED", "bounded-concrete-math", "exact computation"), CHECKED_SENTENCE],
  // Is 100000000000000000039 prime? rests on a proved theorem; Is 1000000000000000000000000000057 prime? on a certified Riemann proof.
  ["cited", checkedClaim("Is 100000000000000000039 prime?", "CONCRETE_COMPUTED", "bounded-concrete-math", "proved theorem"), CITED_SENTENCE],
  ["cited", checkedClaim("Is 1000000000000000000000000000057 prime?", "CONCRETE_COMPUTED", "bounded-concrete-math", "certified Riemann proof"), CITED_SENTENCE],
  // "stated assumption" is defined by the engine but no board question returns it yet: a fixture.
  ["assumed", checkedClaim("Is a very large number prime?", "CONCRETE_COMPUTED", "bounded-concrete-math", "stated assumption"), ASSUMED_SENTENCE],
  ["answered", answeredClaim, "MathCase answered this with exact arithmetic and wrote the Lean statement below. No Lean checker has accepted that statement yet."],
  ["accepted", acceptedClaim, "Lean accepted a proof of this statement."],
  ["ownTarget", own, "This is your claim and your Lean statement. No Lean checker has accepted that statement yet, and MathCase has not checked that the two say the same thing."],
  ["targetRejected", { ...own, receipt: R("target_rejected") }, "Lean checked the proof given for this statement and did not accept it. That does not show the statement is false."],
  ["compilerAccepted", { ...typedClaim, receipt: R("compiler_accepted") }, "Lean compiled this code. It is not tied to a statement, so it does not check your claim."],
  ["compilerRejected", { ...typedClaim, receipt: R("compiler_rejected") }, "Lean did not compile this code."],
  ["toolchainError", { ...own, receipt: R("toolchain_error") }, "The Lean check did not finish (toolchain error). Nothing was checked."],
  ["timeout", { ...own, receipt: R("timeout") }, "The Lean check did not finish (timed out). Nothing was checked."],
  ["aiDraft", { ...own, pipeline: { formalTarget: own.formalTarget, deterministicVerdict: "NOT_INTERPRETED" } }, "An AI draft proposed this Lean statement. No Lean checker has accepted it yet. Check that it says what you meant."]
];

for (const [state, item, sentence] of states) {
  test(`the state card says exactly the certified sentence for: ${state}`, () => {
    const { claimReviewView, receiptSnapshot } = loadClaimReview();
    const view = claimReviewView(item, receiptSnapshot(item));
    assert.equal(view.state, state);
    assert.equal(view.sentence, sentence);
    // No bullet may contradict the sentence.
    const bound = Boolean(item.formalTarget && item.theoremName);
    for (const line of view.checks) {
      if (!bound) assert.doesNotMatch(line, /target is present|Lean accepted the named theorem/);
      if (state !== "accepted") assert.doesNotMatch(line, /saved receipt says Lean accepted/);
      if (bound) assert.doesNotMatch(line, /No exact Lean target has been supplied/);
    }
    if (state === "accepted") assert.ok(view.checks.some(line => /Compare that target with the sentence above/.test(line)));
  });
}

test("the state card never calls a typed or mismatched target answered by exact arithmetic", () => {
  const { claimReviewView } = loadClaimReview();
  assert.notEqual(claimReviewView(own).state, "answered");
  assert.notEqual(claimReviewView({ ...answeredClaim, formalTarget: "(1 : Nat) = 1" }).state, "answered");
  // A target verdict needs a target: an accepted receipt on a claim with no target is not "accepted".
  assert.notEqual(claimReviewView({ ...typedClaim, receipt: { status: "target_accepted" } }).state, "accepted");
});

test("both Lean entry points share one editor; the local receipt option stays separate", () => {
  const technical = html.slice(html.indexOf('<details id="pipeline-technical-details"'), html.indexOf('<details id="pipeline-continue-details"'));
  assert.ok(technical.includes('id="pipeline-lean-details"'), "Lean instructions belong under the technical details");
  const before = html.slice(0, html.indexOf('<details id="pipeline-technical-details"'));
  assert.ok(!before.includes('id="pipeline-lean-details"'));
  assert.equal((before.match(/Check this answer with Lean/g) || []).length, 1);
  assert.equal((html.match(/id="live-frame"/g) || []).length, 1);
  assert.equal((html.match(/id="pipeline-lean-frame"/g) || []).length, 0);
  assert.match(html, /id="lean-editor-source"/);
  assert.match(html, /id="local-check"/);
});

test("opening, replacing and closing the shared editor preserve all saved proof fields", () => {
  const vm = require("node:vm");
  const events = {};
  const node = () => ({ value: "draft", open: false, hidden: true, children: [],
    replaceChildren(...children) { this.children = children; },
    setAttribute() {}, scrollIntoView() {}, focus() {},
    querySelector() { return node(); }, closest() { return node(); },
    addEventListener(type, fn) { events[type] = fn; } });
  const elements = Object.fromEntries(["live-frame", "live-panel", "run-lean", "live-connection-status", "lean-editor-source", "proof-tools"].map(id => [id, node()]));
  let item = { id: "a", title: "My draft", source: "theorem mine : True := trivial\n-- keep me", formalTarget: "True", theoremName: "mine",
    pipeline: { leanSource: "theorem mathcase_pipeline_claim : (2 + 2 : Nat) = 4 := by decide", formalTarget: "(2 + 2 : Nat) = 4" } };
  const saved = JSON.stringify(item);
  let allow = false, prompts = 0;
  const context = { elements, document: { createElement: node }, active: () => item, visibleName: x => x.title,
    targetBindingReady: x => Boolean(x.formalTarget && x.theoremName),
    window: { confirm: () => { prompts++; return allow; } } };
  const start = js.indexOf("function editorUrl(");
  const end = js.indexOf('elements["live-panel"].addEventListener', start);
  vm.runInNewContext(`let editorSession = null; let editorOpener = null; ${js.slice(start, end)}`, context);
  assert.equal(context.loadEditor("generated"), true);
  assert.equal(JSON.stringify(item), saved);
  const original = elements["live-frame"].children[0];
  assert.equal(context.loadEditor("generated"), true);
  assert.equal(elements["live-frame"].children[0], original);
  assert.equal(prompts, 0);
  assert.equal(context.loadEditor("draft"), false);
  assert.equal(elements["live-frame"].children[0], original);
  allow = true;
  assert.equal(context.loadEditor("draft"), true);
  assert.equal(elements["live-frame"].children.length, 1);
  assert.equal(JSON.stringify(item), saved);
  const draftFrame = elements["live-frame"].children[0];
  item.source += "\n-- new local edit";
  context.updateEditorStatus();
  assert.match(elements["live-connection-status"].textContent, /board has changed/);
  assert.equal(elements["live-frame"].children[0], draftFrame);
  const edited = JSON.stringify(item);
  allow = false;
  assert.equal(context.closeEditor(), false);
  item = { ...item, id: "b", title: "Other question" };
  context.updateEditorStatus();
  assert.match(elements["live-connection-status"].textContent, /My draft/);
  assert.equal(context.loadEditor("draft"), false);
  allow = true;
  assert.equal(context.closeEditor(), true);
  assert.equal(elements["live-frame"].children.length, 0);
  assert.equal(JSON.stringify({ ...item, id: "a", title: "My draft" }), edited);
});

test("the assumption cue matches whole words only", () => {
  const { claimReviewView } = loadClaimReview();
  const cue = /Possible assumptions are present/;
  for (const text of ["What is the difference of 9 and 4?", "A shift of 3 and a gift of 2.", "What is 2 + 2?"]) {
    assert.ok(!claimReviewView({ ...typedClaim, statement: text }).checks.some(line => cue.test(line)), text);
  }
  for (const text of ["If a prime divides n², it divides n.", "Assume n is even.", "For every n, n + 0 = n."]) {
    assert.ok(claimReviewView({ ...typedClaim, statement: text }).checks.some(line => cue.test(line)), text);
  }
});

test("a receipt speaks for the case only while it still matches it", () => {
  const { claimReviewView, receiptSnapshot } = loadClaimReview();
  const confirmed = receiptSnapshot(acceptedClaim);
  // Nothing edited: the accepted sentence shows.
  assert.equal(claimReviewView(acceptedClaim, confirmed).sentence, "Lean accepted a proof of this statement.");
  // Not yet confirmed by the comparison: never "accepted".
  assert.notEqual(claimReviewView(acceptedClaim, null).state, "accepted");
  // Each edit makes the receipt stale, and the card falls back to the no-receipt sentence for the edited case.
  const edits = { statement: "What is 61 * (6/5) + 40 * (6/5)?", formalTarget: "(61 : ℚ) * (6 / 5) + 40 * (6 / 5) = 121", theoremName: "other_name", source: "theorem t : True := by trivial" };
  for (const [field, value] of Object.entries(edits)) {
    const view = claimReviewView({ ...acceptedClaim, [field]: value }, confirmed);
    assert.notEqual(view.state, "accepted", field);
    assert.doesNotMatch(view.sentence, /Lean accepted|did not accept|compiled/, field);
  }
  // A source-only (compiler) receipt ignores claim edits but not source edits.
  const compiler = { ...typedClaim, receipt: R("compiler_accepted", { scope: "source" }) };
  const compilerConfirmed = receiptSnapshot(compiler);
  assert.equal(claimReviewView({ ...compiler, statement: "Another claim." }, compilerConfirmed).state, "compilerAccepted");
  assert.notEqual(claimReviewView({ ...compiler, source: "theorem t : False := sorry" }, compilerConfirmed).state, "compilerAccepted");
  // A rejected-target receipt goes stale the same way.
  const rejected = { ...own, receipt: R("target_rejected") };
  assert.notEqual(claimReviewView({ ...rejected, formalTarget: "(1 : Nat) = 1" }, receiptSnapshot(rejected)).state, "targetRejected");
});

test("the checked state needs an exact-checker receipt, no Lean statement and the question as typed", () => {
  const { claimReviewView } = loadClaimReview();
  const written = "This is your claim as written. MathCase has not translated or proved it.";
  // A declined question and an open question stay "written".
  assert.equal(claimReviewView({ ...typedClaim, statement: declinedRun.claim, pipeline: declinedRun }).sentence, written);
  assert.equal(claimReviewView({ ...typedClaim, pipeline: null }).sentence, written);
  // 2 + 2 has a Lean statement, so it stays "answered", never "checked".
  assert.equal(claimReviewView(answeredClaim).state, "answered");
  // Edit the question after the check: the card no longer vouches for it.
  const edited = { ...checkedClaim("Is 91 prime?", "CONCRETE_COMPUTED"), statement: "Is 97 prime?" };
  assert.equal(claimReviewView(edited).sentence, written);
  // The checked card's bullets do not claim a Lean statement exists or that Lean accepted anything.
  for (const item of [checkedClaim("Is 91 prime?", "CONCRETE_COMPUTED"), citedClaim("Is 91 prime?")]) {
    for (const line of claimReviewView(item).checks) assert.doesNotMatch(line, /target is present|Lean-accepted yet|Lean accepted the named|No exact Lean target has been supplied/);
  }
});

test("without rests_on, checked needs a named checker with a checked verdict; an unknown rests_on stays written", () => {
  const { claimReviewView } = loadClaimReview();
  const written = "This is your claim as written. MathCase has not translated or proved it.";
  const noChecker = checkedClaim("Is 91 prime?", "CONCRETE_COMPUTED", "");
  assert.equal(claimReviewView(noChecker).sentence, written);
  const noVerdict = checkedClaim("Is 91 prime?", "", "bounded-concrete-math");
  assert.equal(claimReviewView(noVerdict).sentence, written);
  const notChecked = checkedClaim("Is 91 prime?", "NOT_INTERPRETED", "bounded-concrete-math");
  assert.equal(claimReviewView(notChecked).sentence, written);
  const unknown = checkedClaim("Is 91 prime?", "CONCRETE_COMPUTED", "bounded-concrete-math", "a rumour");
  assert.equal(claimReviewView(unknown).sentence, written);
  // A decline (the board's answer to 10^100 + 267: no receipt, not interpreted) never reaches a checked state.
  const declined = { ...typedClaim, statement: "Is 10^100 + 267 prime?", pipeline: { claim: "Is 10^100 + 267 prime?", nativeReceipt: null, receipt: false, deterministicVerdict: "NOT_INTERPRETED", formalTarget: "" } };
  assert.equal(claimReviewView(declined).sentence, written);
});

test("the saved-questions list groups by classification, newest first, and gives each entry one chip", () => {
  const { sidebarGroups, sidebarChip, receiptSnapshot } = loadClaimReview();
  const REV = "265f836c";
  const run = (category, extra = {}) => ({ claim: "q", problemCategory: category, browserEngine: { source_revision: REV }, formalTarget: "", ...extra });
  const checked = (category, extra = {}) => run(category, { deterministicVerdict: "NATIVE_CHECKED", nativeReceipt: { evidence: { rests_on: "exact computation" } }, checkedBy: "exact", ...extra });
  const item = (id, pipeline, savedAt, extra = {}) => ({ ...typedClaim, id, title: id, statement: "q", pipeline, savedAt, ...extra });
  const items = [
    item("old", checked("arithmetic"), "2026-12-01T12:00:00Z"),
    item("none", checked("arithmetic"), undefined),
    item("new", checked("arithmetic"), "2026-12-10T12:00:00Z"),
    item("prime", checked("everyday exact mathematics"), "2026-12-09T12:00:00Z"),
    item("mine", null, "2026-12-10T12:00:00Z"),
    item("cannot", run("unmatched question", { deterministicVerdict: "NOT_INTERPRETED" }), "2026-12-08T12:00:00Z")
  ];
  const groups = sidebarGroups(items);
  assert.deepEqual(JSON.parse(JSON.stringify(groups.map((g) => [g.label, g.items.map((i) => i.id)]))), [
    ["Arithmetic", ["new", "old", "none"]],
    ["Everyday exact mathematics", ["prime"]],
    ["Not checkable yet", ["cannot"]],
    ["My claims", ["mine"]]
  ]);
  // The chip comes from the state card's own function.
  assert.deepEqual(sidebarChip(items[2], null, REV).key, "answered");
  assert.equal(sidebarChip(items[5], null, REV).key, "declined");
  assert.equal(sidebarChip(items[4], null, REV).key, "draft");
  assert.equal(sidebarChip({ ...items[2], statement: "" }, null, REV).key, "draft");
  const accepted = { ...answeredClaim, receipt: R("target_accepted"), pipeline: { ...answeredClaim.pipeline, browserEngine: { source_revision: REV } } };
  assert.equal(sidebarChip(accepted, receiptSnapshot(accepted), REV).text, "Lean accepted");
  assert.notEqual(sidebarChip(accepted, null, REV).text, "Lean accepted");
});

test("an answer saved by another engine revision, or none recorded, is labelled and never shown as answered", () => {
  const { sidebarChip, savedByEarlierVersion, earlierVersionNote } = loadClaimReview();
  const REV = "265f836c";
  const base = { ...typedClaim, id: "x", title: "x", statement: "q", savedAt: "2026-12-02T12:00:00Z" };
  const pipeline = (browserEngine) => ({ claim: "q", problemCategory: "arithmetic", deterministicVerdict: "NATIVE_CHECKED", nativeReceipt: { evidence: { rests_on: "exact computation" } }, checkedBy: "exact", formalTarget: "", browserEngine });
  assert.equal(savedByEarlierVersion({ ...base, pipeline: pipeline({ source_revision: REV }) }, REV), false);
  assert.equal(savedByEarlierVersion({ ...base, pipeline: pipeline({ source_revision: "8bc67c5a" }) }, REV), true);
  assert.equal(savedByEarlierVersion({ ...base, pipeline: pipeline({}) }, REV), true);
  assert.equal(savedByEarlierVersion({ ...base, pipeline: pipeline(undefined) }, REV), true);
  // No revision known yet (engine script not loaded), no pipeline, or a shared link: never labelled.
  assert.equal(savedByEarlierVersion({ ...base, pipeline: pipeline({}) }, ""), false);
  assert.equal(savedByEarlierVersion({ ...base, pipeline: null }, REV), false);
  assert.equal(savedByEarlierVersion({ ...base, pipeline: { ...pipeline({}), events: [{ type: "shared_link_opened" }] } }, REV), false);
  const stale = { ...base, pipeline: pipeline({ source_revision: "8bc67c5a" }) };
  assert.equal(sidebarChip(stale, null, REV).key, "stale");
  assert.match(earlierVersionNote(stale), /^Saved on [A-Z][a-z]{2} \d{1,2}, 2026 by an earlier version; not rechecked$/);
  assert.equal(earlierVersionNote({ ...stale, savedAt: undefined }), "Saved by an earlier version; not rechecked");
});
