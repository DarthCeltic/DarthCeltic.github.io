"use strict";

// Read old question links, but never retain or generate a question in the address.
// Referrer protection is in the document head; counters are disabled on this page.
let legacyQuestion = new URLSearchParams(location.search).get("question") || "";
if (legacyQuestion) {
  try {
    history.replaceState(null, "", location.pathname + "#board");
  } catch {
    legacyQuestion = ""; // Do not run while the address still exposes the question.
  }
}

const elements = Object.fromEntries(
  Array.from(document.querySelectorAll("[id]"), (element) => [element.id, element])
);
const prefix = "mathcase.visitor.v1.case.";
const selectionKey = "mathcase.visitor.v1.selection";
const guideLevelKey = "mathcase.visitor.v1.guide-level";
const maxCaseBytes = 4 * 1024 * 1024;
const cases = new Map();
const unsaved = new Set();
const outcomes = {
  compiler_accepted: "Lean accepted the source",
  compiler_rejected: "Lean rejected the source",
  target_accepted: "Lean proved the exact formal target from the named theorem",
  target_rejected: "Lean rejected the exact formal target check",
  toolchain_error: "the toolchain encountered an error",
  timeout: "the check timed out"
};
const starters = {
  counterexample: {
    title: "A composite divisor counterexample",
    statement: "A composite number can divide a square without dividing its root: 4 divides 2², but 4 does not divide 2.",
    formalTarget: "(4 : Nat) ∣ 2 ^ 2 ∧ ¬ (4 : Nat) ∣ 2",
    theoremName: "composite_divisor_counterexample",
    source: "theorem composite_divisor_counterexample : (4 : Nat) ∣ 2 ^ 2 ∧ ¬ (4 : Nat) ∣ 2 := by\n  decide\n",
    filename: "CompositeCounterexample.lean"
  },
  prime: {
    title: "A prime divisor of a square",
    statement: "If a prime divides the square of a natural number, it divides the number itself.",
    formalTarget: "∀ (p n : Nat), p.Prime → p ∣ n ^ 2 → p ∣ n",
    theoremName: "prime_dvd_square_implies_prime_dvd",
    source: "import Mathlib.Data.Nat.Prime.Basic\n\ntheorem prime_dvd_square_implies_prime_dvd (p n : Nat) (hp : p.Prime) (h : p ∣ n ^ 2) : p ∣ n := by\n  exact hp.dvd_of_dvd_pow h\n",
    filename: "PrimeDivisorOfSquare.lean"
  },
  transfer: {
    title: "Transfer challenge: prime divides a product square",
    statement: "Use the prime-divides-square result to show that if prime p divides (a*b)², then p divides a or p divides b.",
    formalTarget: "∀ (p a b : Nat), p.Prime → p ∣ (a * b) ^ 2 → p ∣ a ∨ p ∣ b",
    theoremName: "prime_dvd_factor_of_product_square",
    source: "import Mathlib.Data.Nat.Prime.Basic\n\ntheorem prime_dvd_factor_of_product_square (p a b : Nat) (hp : p.Prime) (h : p ∣ (a * b) ^ 2) : p ∣ a ∨ p ∣ b := by\n  -- First use primality on the square, then on the product.\n  ",
    filename: "PrimeProductSquareTransfer.lean"
  }
};
let activeId = "";
let comparison = 0;
let targetComparison = 0;
let fractionComparison = 0;
let pipelineRunning = false;
let editorSession = null;
let editorOpener = null;

function readCase(value) {
  if (!value) return null;
  const item = JSON.parse(value);
  if (typeof item?.id !== "string" || typeof item.title !== "string" ||
      typeof item.statement !== "string" || typeof item.source !== "string") return null;
  item.notes = typeof item.notes === "string" ? item.notes : "";
  item.formalTarget = typeof item.formalTarget === "string" ? item.formalTarget : "";
  item.theoremName = typeof item.theoremName === "string" ? item.theoremName : "";
  // New pipeline claims keep an automatic short name until the visitor edits
  // it.  Older records without this marker retain their explicit title.
  item.titleLocked = typeof item.titleLocked === "boolean"
    ? item.titleLocked : (!item.pipeline && Boolean(item.title.trim()));
  item.receipt = normalizeStoredReceipt(item.receipt);
  withholdUnrunPipeline(item);
  return item;
}

// Only a result this browser's own engine produced is shown as a result. A
// shared link or a case file is only a question: whatever verdict, teaching or
// Lean text an older link, file or earlier board stored from it was supplied by
// its author, not produced here, so it is never shown, labelled or not. The
// engine stamps its own runs (ranInThisBrowser); a stored question without the
// stamp reads as "not checked yet" until it is run again.
function withholdUnrunPipeline(item) {
  const run = item.pipeline;
  if (!run || typeof run !== "object" || run.ranInThisBrowser === true || run.sharedNotChecked) return;
  const fromLink = isImportedPipeline(run);
  if (item.formalTarget === run.formalTarget) { item.formalTarget = ""; item.theoremName = ""; }
  if (item.source === run.leanSource) item.source = "";
  const events = Array.isArray(run.events) ? run.events : [];
  item.pipeline = sharedNotChecked(
    typeof run.claim === "string" ? run.claim : item.statement,
    typeof run.claimSha256 === "string" ? run.claimSha256 : "",
    fromLink ? events.slice(1) : events.filter((event) => event && typeof event.note === "string"),
    fromLink ? "link" : "saved"
  );
}

const notCheckedWording = {
  link: ["Shared question, not checked yet", "This question came from a shared link. Nothing has been checked yet.", "shared_link_opened"],
  file: ["Imported question, not checked yet", "This question came from a case file. Nothing has been checked yet.", "case_file_opened"],
  saved: ["Saved question, not checked yet", "This question was saved without a result from this browser. Nothing has been checked yet.", "saved_question_withheld"]
};

function sharedNotChecked(claim, claimSha256 = "", laterEvents = [], origin = "link") {
  const [headline, teaching, opened] = notCheckedWording[origin] || notCheckedWording.link;
  return {
    schema: "mathcase-plain-pipeline-v1", pipelineId: "shared", claim,
    status: "NEEDS_FORMALIZATION_REVIEW", deterministicVerdict: "NOT_CHECKED",
    plainAnswer: headline, answer: { headline, rows: [] },
    formalTarget: "", leanSource: "", sharedNotChecked: true, notCheckedOrigin: origin,
    teaching,
    breakdown: ["Read the question in its original words.", "Nothing has been checked yet."],
    questions: [], claimSha256,
    events: [{ type: opened, iteration: 0 }, ...laterEvents]
  };
}

function newCase(title = "", statement = "", source = "", filename = "", formalTarget = "", theoremName = "") {
  const id = crypto.randomUUID?.() || Date.now() + "-" + Math.random().toString(36).slice(2);
  return {
    id, title, titleLocked: Boolean(title.trim()), statement, notes: "", formalTarget,
    theoremName, source, filename, receipt: null, savedAt: new Date().toISOString()
  };
}

function save(item) {
  cases.set(item.id, item);
  try {
    localStorage.setItem(prefix + item.id, JSON.stringify(item));
    unsaved.delete(item.id);
  } catch {
    // Preserve the working copy in memory if browser storage is full or disabled.
    unsaved.add(item.id);
  }
  showSaveState();
}

function showSaveState() {
  const failed = unsaved.has(activeId);
  elements["save-state"].textContent = failed ? "Browser save failed. Save a claim file to keep your work." : "Saved in this browser";
  elements["save-state"].classList.toggle("error", failed);
}

function active() { return cases.get(activeId); }

function updateCase(id, changes) {
  let item = cases.get(id);
  if (!unsaved.has(id)) {
    try {
      const latest = readCase(localStorage.getItem(prefix + id));
      if (latest) item = latest;
    } catch { /* Keep the in-memory draft available. */ }
  }
  save({ ...item, ...changes });
  updateEditorStatus();
}

function report(message = "", error = false) {
  elements.feedback.textContent = message;
  elements.feedback.classList.toggle("error", error);
}

function visibleName(item) { return item.title.trim() || "Untitled case"; }

// The saved-questions list: grouped by classification, newest first, one status chip per entry.
const sidebarGroupOpen = new Map();
let sidebarDrawerOpen = false;

function renderCases() {
  const items = [...cases.values()].filter((item) => !isStarterCase(item));
  const groups = sidebarGroups(items);
  const fragment = document.createDocumentFragment();
  const toggle = elements["cases-toggle"];
  if (toggle) {
    toggle.textContent = `My questions (${items.length})`;
    toggle.setAttribute("aria-expanded", String(sidebarDrawerOpen));
  }
  document.getElementById("library")?.classList.toggle("drawer-open", sidebarDrawerOpen);
  if (!items.length) {
    const empty = document.createElement("p");
    empty.className = "cases-empty";
    empty.textContent = "Questions you check are saved here, in this browser only.";
    fragment.append(empty);
  }
  groups.forEach((group, index) => {
    const holdsActive = group.items.some((item) => item.id === activeId);
    const open = sidebarGroupOpen.has(group.label) ? sidebarGroupOpen.get(group.label) : holdsActive;
    const wrap = document.createElement("div");
    wrap.className = "case-group";
    const heading = document.createElement("h3");
    heading.className = "case-group-heading";
    const head = document.createElement("button");
    head.type = "button";
    head.className = "case-group-head";
    head.dataset.group = group.label;
    head.id = `case-group-head-${index}`;
    head.setAttribute("aria-expanded", String(open));
    head.setAttribute("aria-controls", `case-group-list-${index}`);
    const label = document.createElement("span");
    label.textContent = `${group.label} (${group.items.length})`;
    head.append(label);
    heading.append(head);
    const list = document.createElement("div");
    list.className = "case-group-list";
    list.id = `case-group-list-${index}`;
    list.hidden = !open;
    for (const item of group.items) {
      const row = document.createElement("div");
      row.className = "case-row";
      const button = document.createElement("button");
      button.type = "button";
      button.className = "case-link";
      button.dataset.caseId = item.id;
      if (item.id === activeId) button.setAttribute("aria-current", "true");
      const name = document.createElement("span");
      name.className = "case-name";
      name.textContent = visibleName(item);
      const excerpt = document.createElement("span");
      excerpt.className = "case-excerpt";
      excerpt.textContent = item.statement.trim() || "No statement yet";
      const meta = document.createElement("span");
      meta.className = "case-meta";
      const chip = sidebarChip(item, item.id === activeId ? confirmedReceipt : null, currentEngineRevision());
      const when = savedOnLabel(item);
      if (when) {
        const date = document.createElement("span");
        date.className = "case-date";
        date.textContent = when;
        meta.append(date);
      }
      const status = document.createElement("span");
      status.className = `case-chip chip-${chip.key}`;
      status.textContent = chip.text;
      meta.append(status);
      button.append(name, excerpt, meta);
      if (chip.key === "stale") {
        const earlier = document.createElement("span");
        earlier.className = "case-earlier";
        earlier.textContent = chip.note;
        button.append(earlier);
      }
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "case-remove";
      remove.dataset.removeId = item.id;
      remove.setAttribute("aria-label", `Remove “${visibleName(item)}” from this browser`);
      remove.textContent = "Remove";
      row.append(button, remove);
      list.append(row);
    }
    wrap.append(heading, list);
    fragment.append(wrap);
  });
  if (items.length) {
    const clear = document.createElement("button");
    clear.type = "button";
    clear.className = "cases-clear";
    clear.id = "cases-clear";
    clear.textContent = "Clear this board";
    fragment.append(clear);
  }
  elements.cases.replaceChildren(fragment);
}

function currentEngineRevision() {
  return globalThis.MathCasePyodide?.diagnostics?.().sourceRevision || "";
}

function isStarterCase(item) {
  if (item.pipeline || item.receipt || item.notes.trim()) return false;
  return Object.values(starters).some((starter) =>
    item.filename === starter.filename && item.statement === starter.statement &&
    item.formalTarget === starter.formalTarget && item.theoremName === starter.theoremName &&
    item.source === starter.source);
}

function removeCase(id) {
  if (!cases.has(id)) return;
  cases.delete(id);
  unsaved.delete(id);
  try { localStorage.removeItem(prefix + id); } catch { /* The list still updates. */ }
  settleAfterRemoval(id === activeId);
}

function clearBoard() {
  for (const id of [...cases.keys()]) {
    cases.delete(id);
    unsaved.delete(id);
    try { localStorage.removeItem(prefix + id); } catch { /* The list still updates. */ }
  }
  sidebarGroupOpen.clear();
  settleAfterRemoval(true);
}

function settleAfterRemoval(openNext) {
  if (!cases.size) {
    const starter = starters.counterexample;
    save(newCase(starter.title, starter.statement, starter.source, starter.filename,
      starter.formalTarget, starter.theoremName));
  }
  if (openNext || !cases.has(activeId)) {
    const listed = sidebarGroups([...cases.values()].filter((item) => !isStarterCase(item)))
      .flatMap((group) => group.items);
    openCase((listed[0] || cases.values().next().value).id);
  } else {
    renderCases();
  }
}

function filename(item) {
  const text = (item.filename || visibleName(item)).replace(/\.lean$/i, "");
  const clean = text.replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^[-_]+|[-_]+$/g, "").slice(0, 96);
  const base = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(clean) ? "Case_" + clean : clean;
  return (base || "MyCase") + ".lean";
}

function casePacketFilename(item) {
  return filename(item).replace(/\.lean$/i, ".mathcase.json");
}

function validLeanName(value) {
  return /^(?:_root_\.)?[A-Za-z_][A-Za-z0-9_']*(?:\.[A-Za-z_][A-Za-z0-9_']*)*$/.test(value.trim());
}

function targetBindingReady(item) {
  return Boolean(item.formalTarget.trim() && validLeanName(item.theoremName || ""));
}

// One table of certified sentences; the state function below only chooses a key.
const claimReviewSentences = {
  empty: "Write your claim in plain words first. It stays a draft until Lean has checked it.",
  written: "This is your claim as written. MathCase has not translated or proved it.",
  answered: "MathCase answered this with exact arithmetic and wrote the Lean statement below. No Lean checker has accepted that statement yet.",
  checked: "MathCase checked this by exact computation. No Lean statement was written for it, so Lean has not checked it.",
  cited: "MathCase answered this using a cited result, named in the answer. No Lean statement was written for it, so Lean has not checked it.",
  assumed: "MathCase answered this under an assumption stated in the answer. No Lean statement was written for it, so Lean has not checked it.",
  accepted: "Lean accepted a proof of this statement.",
  ownTarget: "This is your claim and your Lean statement. No Lean checker has accepted that statement yet, and MathCase has not checked that the two say the same thing.",
  targetRejected: "Lean checked the proof given for this statement and did not accept it. That does not show the statement is false.",
  compilerAccepted: "Lean compiled this code. It is not tied to a statement, so it does not check your claim.",
  compilerRejected: "Lean did not compile this code.",
  toolchainError: "The Lean check did not finish (toolchain error). Nothing was checked.",
  timeout: "The Lean check did not finish (timed out). Nothing was checked.",
  aiDraft: "An AI draft proposed this Lean statement. No Lean checker has accepted it yet. Check that it says what you meant."
};

const receiptStateKeys = {
  target_accepted: "accepted",
  target_rejected: "targetRejected",
  compiler_accepted: "compilerAccepted",
  compiler_rejected: "compilerRejected",
  toolchain_error: "toolchainError",
  timeout: "timeout"
};

function pipelineTargetMatches(item) {
  const run = item.pipeline;
  return Boolean(run && run.formalTarget && run.formalTarget === item.formalTarget);
}

function exactCheckerReceipt(run) {
  return Boolean(run && (run.nativeReceipt || run.receipt || run.deterministicVerdict === "NATIVE_CHECKED"));
}

function answeredByExactArithmetic(item) {
  return pipelineTargetMatches(item) && exactCheckerReceipt(item.pipeline);
}

// What an exact-checked answer rests on: the engine writes it into the receipt's evidence
// (number_theory.py: "exact computation", "proved theorem", "certified Riemann proof",
// "stated assumption"). Answers from the simpler checkers carry no such field.
const restsOnStates = {
  "exact computation": "checked",
  "proved theorem": "cited",
  "certified Riemann proof": "cited",
  "stated assumption": "assumed"
};

function restsOn(run) {
  return run?.nativeReceipt?.evidence?.rests_on ?? run?.formalization?.native_receipt?.evidence?.rests_on ?? null;
}

// An exact checker answered the question as typed and no Lean statement is kept in the case.
// (A checker's answer may still carry a candidate statement, as the motion answer does; only
// the case's own statement decides whether Lean is involved.)
function checkedWithoutLeanStatement(item) {
  const run = item.pipeline;
  if (!(exactCheckerReceipt(run) && !run.sharedNotChecked && !item.formalTarget.trim()
    && typeof run.claim === "string" && run.claim.trim() === item.statement.trim())) return null;
  const rests = restsOn(run);
  if (rests !== null) return Object.hasOwn(restsOnStates, rests) ? restsOnStates[rests] : null;
  // No rests_on: it counts as exact computation only when a named checker gave a checked verdict.
  const checker = run.checkedBy || run.formalization?.statement_check?.checker || "";
  const verdict = run.deterministicVerdict || "";
  return checker && verdict && !/^(NOT_INTERPRETED|NOT_CHECKED)$/.test(verdict) ? "checked" : null;
}

// The receipt that compareReceipt has confirmed against the current case.
// It is a snapshot of what was compared, so any later edit makes it stale at once.
let confirmedReceipt = null;

function receiptSnapshot(item) {
  const receipt = item.receipt;
  if (!receipt) return null;
  return {
    id: item.id, status: receipt.status, receiptSourceSha: receipt.source_sha256 || "", scope: receipt.scope || "",
    source: item.source, formalTarget: item.formalTarget || "", statement: item.statement || "", theoremName: item.theoremName || ""
  };
}

function receiptStillMatches(item, confirmed) {
  const now = receiptSnapshot(item);
  if (!now || !confirmed) return false;
  if (now.id !== confirmed.id || now.status !== confirmed.status || now.receiptSourceSha !== confirmed.receiptSourceSha
      || now.source !== confirmed.source) return false;
  return now.scope !== "target_and_axioms"
    || (now.formalTarget === confirmed.formalTarget && now.statement === confirmed.statement && now.theoremName === confirmed.theoremName);
}

function claimReviewState(item, confirmed = confirmedReceipt) {
  if (!item.statement.trim()) return "empty";
  const bound = targetBindingReady(item);
  // A receipt speaks for the case only while it still matches it (compareReceipt's test).
  const fromReceipt = receiptStillMatches(item, confirmed) ? receiptStateKeys[item.receipt.status] : null;
  // A target verdict needs a target; a compiler or toolchain outcome does not.
  if (fromReceipt && (bound || !/^(accepted|targetRejected)$/.test(fromReceipt))) return fromReceipt;
  if (!bound) return checkedWithoutLeanStatement(item) || "written";
  if (answeredByExactArithmetic(item)) return "answered";
  if (pipelineTargetMatches(item) && item.pipeline.deterministicVerdict === "NOT_INTERPRETED") return "aiDraft";
  return "ownTarget";
}

function claimReviewView(item, confirmed = confirmedReceipt) {
  const state = claimReviewState(item, confirmed);
  const statement = item.statement.trim();
  const checks = [];
  if (state === "empty") {
    checks.push("Write the objects, conditions, and result in your own words.");
  } else {
    const hasAssumptionCue = /\b(if|given|assume|suppose|for every|for all|whenever|provided)\b|[∀→]/i.test(statement);
    checks.push(hasAssumptionCue
      ? "Possible assumptions are present; check that none are missing."
      : "Add the conditions that must be true before the conclusion follows (for example, “if …” or “for every …”).");
    checks.push("Check that the sentence says exactly what you want to prove, including the quantities and result.");
    if (state === "accepted") {
      checks.push("A saved receipt says Lean accepted the named theorem for the exact formal target. Compare that target with the sentence above.");
    } else if (targetBindingReady(item)) {
      checks.push("An exact Lean target is present, but it is not recorded as Lean-accepted yet.");
    } else if (state === "checked" || state === "cited" || state === "assumed") {
      checks.push("No Lean statement has been written for this answer. An AI draft can propose one, but it is not a checked translation.");
    } else {
      checks.push("No exact Lean target has been supplied yet. An AI draft can propose one, but it is not a checked translation.");
    }
  }
  return { state, sentence: claimReviewSentences[state], checks };
}

// Sidebar logic. Group, order, chip and the earlier-version label are plain functions of a saved entry.
function savedTime(item) {
  const time = Date.parse(item.savedAt || "");
  return Number.isFinite(time) ? time : 0;
}

function savedOnLabel(item) {
  const time = savedTime(item);
  return time ? new Date(time).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
}

function sidebarGroupLabel(item) {
  const run = item.pipeline;
  if (!run) return "My claims";
  const topic = run.problemCategory || globalThis.MathCasePipeline?.topicFromClaim?.(run.claim || item.statement)?.problemCategory || "";
  if (!topic) return "My claims";
  if (topic === "unmatched question") return "Not checkable yet";
  return topic.charAt(0).toUpperCase() + topic.slice(1);
}

function sidebarGroups(items) {
  const groups = new Map();
  items.forEach((item, position) => {
    const label = sidebarGroupLabel(item);
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push({ item, position });
  });
  return [...groups.entries()]
    .map(([label, entries]) => ({
      label,
      // Newest first; entries saved before dates were kept stay last, in their stored order.
      items: entries.sort((a, b) => savedTime(b.item) - savedTime(a.item) || a.position - b.position).map((entry) => entry.item)
    }))
    .sort((a, b) => (a.label === "My claims") - (b.label === "My claims") || a.label.localeCompare(b.label));
}

// An answer saved by a board that ran a different engine revision (or none recorded) is not rechecked here.
function savedByEarlierVersion(item, revision) {
  const run = item.pipeline;
  if (!run || !revision || run.sharedNotChecked || run.events?.[0]?.type === "shared_link_opened") return false;
  const saved = run.browserEngine?.source_revision || run.browserEngine?.sourceRevision || "";
  return saved !== revision;
}

function earlierVersionNote(item) {
  const when = savedOnLabel(item);
  return when ? `Saved on ${when} by an earlier version; not rechecked` : "Saved by an earlier version; not rechecked";
}

// One status chip, taken from the same state function as the state card.
function sidebarChip(item, confirmed, revision) {
  // A question this browser has not run says so; the chip follows the result once it is run.
  if (item.pipeline?.sharedNotChecked) return { key: "unchecked", text: "not checked" };
  if (savedByEarlierVersion(item, revision)) return { key: "stale", text: "not rechecked", note: earlierVersionNote(item) };
  const state = claimReviewState(item, confirmed);
  if (state === "accepted" || state === "compilerAccepted") return { key: "lean", text: "Lean accepted" };
  if (state === "answered" || state === "checked" || state === "cited" || state === "assumed") return { key: "answered", text: "answered" };
  const run = item.pipeline;
  if (run && state === "written" && !exactCheckerReceipt(run) && !run.formalTarget) return { key: "declined", text: "declined" };
  return { key: "draft", text: "draft" };
}

function updateClaimReview() {
  const item = active();
  if (!item || !elements["claim-review-status"]) return;
  const view = claimReviewView(item);
  elements["claim-review-text"].textContent = item.statement.trim() || "Nothing written yet.";
  elements["claim-review-status"].textContent = view.sentence;
  elements["claim-review-checks"].replaceChildren(...view.checks.map(text => { const li = document.createElement("li"); li.textContent = text; return li; }));
}

function updateActions() {
  const item = active();
  const startCopy = elements["board-start-copy"];
  if (startCopy && item) {
    startCopy.textContent = item.statement.trim()
      ? "Your saved work is below. Try a worked example, or type your own question."
      : "Try a worked example, or type a question below. MathCase shows what it understood and how to check the answer.";
  }
  const packet = casePacketFilename(item);
  const receipt = packet.replace(/\.mathcase\.json$/i, ".receipt.json");
  elements["check-command"].textContent = "python scripts/check_visitor_case.py --case-packet " + packet + " --receipt " + receipt;
  elements["check-scope"].textContent = targetBindingReady(item)
    ? "The generated check asks Lean to prove the exact proposition above from “" + item.theoremName.trim() + "” and prints that theorem’s axioms. It does not decide whether the plain-language sentence means the same thing."
    : "For an exact-target check, open the technical section above, fill the exact proposition and its Lean declaration name. Without both, Lean checks only the source code.";
  elements["web-editor"].disabled = !item.source.trim();
  elements["run-lean"].disabled = !item.source.trim();
  elements["copy-ai"].disabled = !item.source.trim() && !item.statement.trim();
  elements["ai-panel"].hidden = true;
  elements["ai-panel"].open = false;
  elements["copy-status"].textContent = "";
  updateClaimReview();
}

function starterName(title) {
  const words = String(title || "claim").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  const suffix = words || "claim";
  return "claim_" + suffix.slice(0, 48);
}

function starterSource(item, theoremName) {
  const claim = item.statement.trim().replace(/\r\n?/g, "\n").replace(/\*\//g, "* /");
  return [
    "/-",
    "MathCase local scaffold. Write the statement Lean should check.",
    "Plain-language claim:",
    claim,
    "Next: replace True with the exact Lean proposition, then compare it",
    "with the words above before running Lean.",
    "-/",
    `theorem ${theoremName} : True := by`,
    "  trivial",
    ""
  ].join("\n");
}

function parseConcreteNatEquality(statement) {
  const normalized = String(statement || "")
    .trim()
    .replace(/[×·]/g, "*")
    .replace(/\bis\s+equal\s+to\b/gi, "=")
    .replace(/\bequals?\b/gi, "=")
    .replace(/\bplus\b/gi, "+")
    .replace(/\btimes\b|\bmultiplied\s+by\b/gi, "*")
    .replace(/\s+/g, " ");
  const pieces = normalized.split("=");
  if (pieces.length !== 2) return null;
  const expression = /^\d+(?:\s*[+*^]\s*\d+)*$/;
  const left = pieces[0].trim();
  const right = pieces[1].trim();
  if (!expression.test(left) || !expression.test(right) || left.length > 64 || right.length > 64) return null;
  return {
    normalized: left + " = " + right,
    formalTarget: "(" + left + " : Nat) = (" + right + " : Nat)"
  };
}

function arithmeticSource(item, theoremName, parsed) {
  const claim = item.statement.trim().replace(/\r\n?/g, "\n").replace(/\*\//g, "* /").replace(/\/-/g, "/ -").replace(/-\//g, "- /");
  return [
    "/-",
    "MathCase conservative arithmetic interpretation — review before running Lean.",
    "Original plain-language claim:",
    claim,
    "Recognized form: " + parsed.normalized,
    "This handles only closed natural-number arithmetic; it is a candidate translation, not a proof of the English sentence.",
    "-/",
    `theorem ${theoremName} : ${parsed.formalTarget} := by`,
    "  decide",
    ""
  ].join("\n");
}

function openCase(id, preserveShareLink = false) {
  const linkedFraction = location.hash.startsWith("#fraction-receipt=");
  const linkedPipeline = location.hash.startsWith("#pipeline=");
  const destination = cases.get(id);
  if (!preserveShareLink && activeId && (
    (linkedFraction && (!destination?.fractionReceipt || id !== activeId)) ||
    (linkedPipeline && (!isImportedPipeline(destination?.pipeline) || id !== activeId))
  )) {
    history.replaceState(null, "", location.pathname + location.search + "#board");
  }
  activeId = id;
  updateEditorStatus();
  const item = active();
  elements["pipeline-entry"].open = !item.fractionReceipt || Boolean(item.pipeline);
  elements["case-title"].value = item.title;
  elements.statement.value = item.statement;
  elements["working-notes"].value = item.notes;
  elements["formal-target"].value = item.formalTarget || "";
  elements["theorem-name"].value = item.theoremName || "";
  elements.lean.value = item.source;
  try { localStorage.setItem(selectionKey, id); } catch { /* The case still opens. */ }
  showSaveState();
  renderCases();
  updateActions();
  compareReceipt();
  compareTarget();
  compareFractionReceipt();
  fractionStatus();
  renderPipeline(item.pipeline || null);
  renderEarlierNotice(item);
  report();
}

// An answer saved by an earlier version of the board is shown for what it is, not as a live answer.
function renderEarlierNotice(item) {
  const earlier = savedByEarlierVersion(item, currentEngineRevision());
  const label = elements["pipeline-answer-label"];
  const note = elements["pipeline-earlier-note"];
  if (label) label.textContent = earlier ? "Earlier answer, not rechecked" : "Answer";
  if (note) {
    note.hidden = !earlier;
    note.textContent = earlier ? `${earlierVersionNote(item)}. Ask the question again to check it with this board.` : "";
  }
}

function renderPipeline(state) {
  if (!elements["pipeline-result"]) return;
  const questions = state && Array.isArray(state.questions)
    ? state.questions.filter((question) => !/^Run (the|the generated) /u.test(question))
    : [];
  // A read-only browser-test hook. It exposes the already-rendered Python
  // projection, never credentials or provider data, so the typed board test
  // can compare status and receipt fingerprints with the source scoreboard.
  window.__MATHCASE_LAST_PIPELINE = state;
  elements["pipeline-result"].hidden = !state;
  if (!state) {
    elements["pipeline-status"].textContent = "";
    elements["pipeline-claim"].value = "";
    return;
  }
  elements["pipeline-claim"].value = state.claim || "";
  const answer = state.answer || {
    headline: state.formalTarget ? "Ready to check with Lean" : "I can't check this one yet",
    rows: state.formalTarget ? [["Statement to check", state.formalTarget]] : []
  };
  const hasReceipt = Boolean(state.nativeReceipt || state.receipt || state.deterministicVerdict === "NATIVE_CHECKED");
  const declinedWithoutTarget = !hasReceipt && !state.formalTarget && state.status !== "ENGINE_UNAVAILABLE";
  // A decline that carries its own plain-words reason (for example units that cannot be converted) keeps that reason as the headline.
  const unmatchedQuestion = declinedWithoutTarget && !state.plainAnswer &&
    (!state.problemCategory || state.problemCategory === "unmatched question");
  const answerHeadline = unmatchedQuestion
    ? "I can't check this one yet"
    : answer.headline;
  elements["pipeline-answer-headline"].textContent = answerHeadline;
  if (elements["pipeline-answer-note"]) {
    const answerNote = hasReceipt
      ? `Checked: ${window.MathCasePipeline.checkerLabel(state.checkedBy)}. Not checked: a Lean kernel proof for this statement yet.`
      : state.status === "ENGINE_UNAVAILABLE"
        ? "Nothing was checked because the browser engine is unavailable."
        : unmatchedQuestion
          ? "I couldn't tell what kind of math question this is, so nothing was checked."
          : (state.teaching || "MathCase recognised this kind of question, but it cannot check it yet.");
    elements["pipeline-answer-note"].textContent = answerNote === answerHeadline ? "" : answerNote;
  }
  if (elements["pipeline-answer-help"]) {
    elements["pipeline-answer-help"].hidden = !unmatchedQuestion;
    elements["pipeline-answer-help"].textContent = unmatchedQuestion
      ? 'Try: "What is 12 × 12?" or "Is 91 prime?"'
      : "";
  }
  const related = elements["pipeline-related"];
  related.hidden = state.related !== "prime" && state.related !== "fraction";
  if (!related.hidden) {
    related.href = state.related === "prime" ? "?starter=prime#case-title" : "../tools.html#fraction-identity";
    related.textContent = state.related === "prime" ? "Open the worked prime example" : "Try the fraction activity";
    if (state.related === "fraction" && state.fractionReceipt) {
      void MathCaseFractionReceipt.verify(state.fractionReceipt).then(({ receipt }) => {
        if (active()?.pipeline !== state) return;
        related.href = location.pathname + MathCaseFractionReceipt.fragment(receipt);
        related.textContent = "Open the fraction receipt";
      }).catch(() => { /* The activity stays available for a fresh calculation. */ });
    }
  }
  elements["pipeline-answer-rows"].replaceChildren(...(answer.rows || []).flatMap(([label, value]) => {
    const dt = document.createElement("dt"); dt.textContent = label;
    const dd = document.createElement("dd"); dd.textContent = value;
    return [dt, dd];
  }));
  elements["pipeline-answer-rows"].hidden = !(answer.rows || []).length;
  if (elements["pipeline-answer-details"]) {
    elements["pipeline-answer-details"].hidden = !(answer.rows || []).length;
    elements["pipeline-answer-details"].open = false;
  }
  // Older shares may carry a stale topic, and compact shares omit it. Derive
  // the displayed fallback from the original words without rerunning the case.
  const topic = state.problemCategory ? state : window.MathCasePipeline.topicFromClaim(state.claim || "");
  const category = topic.problemCategory
    ? topic.problemCategory + (topic.problemSubcategory ? " · " + topic.problemSubcategory : "")
    : "Not classified yet";
  if (elements["pipeline-case-meta"]) {
    const engine = state.browserEngine ? (() => {
      const status = String(state.browserEngine.status || "").toUpperCase();
      if (hasReceipt && Number.isFinite(state.browserEngine.check_ms)) {
        return ` Browser Python ${state.browserEngine.pyodide_version || "engine"} checked this claim in ${state.browserEngine.check_ms} ms after load.`;
      }
      if (status === "LOADING") return " Browser Python is loading; the first check takes a few seconds.";
      if (status === "FAILED" || status === "NOT_LOADED") return " Browser Python is unavailable; nothing was checked.";
      return ` Browser Python ${state.browserEngine.pyodide_version || "engine"} loaded; no receipt was produced.`;
    })() : "";
    elements["pipeline-case-meta"].textContent = !hasReceipt && !state.formalTarget
      ? "Saved to this board."
      : state.formalTarget
      ? `Saved to this board · ${category}. The exact Lean statement below is a candidate until a checker accepts it.${engine}`
      : `Saved to this board · ${category}.${engine}`;
  }
  elements["pipeline-answer-actions"].hidden = !state.formalTarget;
  // A question that was not run by this browser can be run from the card itself.
  if (elements["pipeline-recheck"]) {
    elements["pipeline-recheck"].hidden = !state.sharedNotChecked;
    if (state.sharedNotChecked && elements["pipeline-recheck-status"]) {
      elements["pipeline-recheck-status"].textContent = "Runs this question in your browser. No AI service is called and it costs nothing.";
    }
  }
  const localLean = leanHelperRemembered();
  elements["pipeline-answer-check"].textContent = localLean ? "Check this answer with my Lean" : "Check this answer with Lean";
  if (elements["pipeline-answer-check-hint"]) {
    elements["pipeline-answer-check-hint"].textContent = localLean
      ? "Uses the Lean helper on your computer."
      : "Opens the free online Lean editor below.";
  }
  elements["pipeline-questions"].replaceChildren(...questions.map((question) => {
    const li = document.createElement("li"); li.textContent = question; return li;
  }));
  elements["pipeline-questions-box"].hidden = !questions.length;
  elements["pipeline-category"].textContent = category;
  elements["pipeline-stage"].textContent = state.status || "Review";
  elements["pipeline-verdict"].textContent = state.deterministicVerdict || "Not interpreted";
  elements["pipeline-teaching"].textContent = String(state.teaching || "I couldn't tell what kind of math question this is, so nothing was checked.")
    .replace(/deterministic pre-check/gi, "exact typed check")
    .replace(/open formalization/gi, "needs a clearer question")
    .replace(/objects, assumptions, and conclusion/gi, "quantities, conditions, and result");
  elements["pipeline-claim-hash"].textContent = state.claimSha256 || "Not available";
  elements["pipeline-target"].textContent = state.formalTarget || "No exact target proposed yet.";
  elements["pipeline-source"].textContent = state.leanSource || "No Lean candidate proposed yet.";
  elements["pipeline-lean-details"].hidden = !state.formalTarget;
  const breakdown = Array.isArray(state.breakdown) && state.breakdown.length
    ? state.breakdown
    : hasReceipt
      ? [
        "Read the question in its original words.",
        "Used the selected exact checker.",
        "Saved the receipt so someone else can check the same result."
      ]
      : [
        "Read the question in its original words.",
        state.teaching || "Asked for the missing interpretation before checking."
      ];
  elements["pipeline-breakdown"].replaceChildren(...breakdown.map((step) => {
    const li = document.createElement("li"); li.textContent = step; return li;
  }));
  const ai = state.aiGuidance && typeof state.aiGuidance === "object" ? state.aiGuidance : null;
  elements["pipeline-ai-guidance"].textContent = "Your words are kept as you wrote them. An answer is only called checked when it has a receipt.";
  const events = Array.isArray(state.events) ? state.events : [];
  elements["pipeline-events"].textContent = events.length
    ? events.map((event, index) => `${index + 1}. ${event.type}${event.note ? ": " + event.note : ""}`).join("\n")
    : "No continuation events yet.";
  elements["pipeline-status"].textContent = state.sharedNotChecked
    ? (notCheckedWording[state.notCheckedOrigin] || notCheckedWording.link)[0] + "."
    : state.formalTarget
    ? "Answer ready. You can check its statement with Lean."
    : !hasReceipt ? "Saved. See what would help below." : state.status === "NEEDS_FORMALIZATION_REVIEW" ? "Saved. Review the question and its assumptions below." : "Saved. See the answer and the calculation below.";
  if (elements["pipeline-local-status"] && leanCheckRunning !== state.formalTarget) {
    elements["pipeline-local-status"].textContent = "";
  }
  renderLeanVerdict(state.formalTarget);
  if (state.formalTarget && leanHelperRemembered() && !leanVerdicts.has(state.formalTarget)) {
    checkWithLocalLean({ automatic: true });
  }
}

function closePipelineEditor() {
  return closeEditor();
}

function openPipelineEditor() {
  loadEditor("generated");
}

// The public Lean editor does not accept automated clients, so an automatic verdict
// comes only from the visitor's own Lean, through lean-helper.py on 127.0.0.1.
// Verdicts are kept for this page visit only, so an imported case file cannot claim one.
const leanHelperUrl = "http://127.0.0.1:8797";
const leanHelperKey = "mathcase.visitor.v1.lean-helper";
const leanVerdicts = new Map();
let leanCheckRunning = "";

function acceptedLeanRun(report) {
  if (!report) return null;
  const disproved = report.verdict === "LEAN_DISPROVED";
  if (report.verdict !== "LEAN_PROVED" && !disproved) return null;
  const run = disproved ? report.negation : report.claim;
  const expected = disproved ? `¬ (${report.statement})` : report.statement;
  if (run?.accepted !== true || run.exitCode !== 0 || run.statement !== expected ||
      !Array.isArray(run.axioms) || run.axioms.includes("sorryAx") ||
      typeof run.source !== "string" || typeof run.sourceSha256 !== "string") return null;
  return run;
}

async function leanCheckPacket(state, report) {
  if (state.formalTarget !== report?.statement) throw new Error("The check belongs to a different proposition.");
  const run = acceptedLeanRun(report);
  if (!run || await window.MathCasePipeline.digest(run.source) !== run.sourceSha256 ||
      await window.MathCasePipeline.digest(report.statement) !== report.statementSha256) {
    throw new Error("The check's source or proposition could not be matched. Run the check again.");
  }
  const interpretation = {
    answer: state.answer || null,
    steps: state.breakdown || [],
    questions: state.questions || []
  };
  const rows = interpretation.answer?.rows || [];
  const notes = [
    interpretation.answer?.headline,
    ...rows.map(([label, value]) => `${label}: ${value}`),
    ...interpretation.steps,
    ...interpretation.questions
  ].filter(Boolean).join("\n");
  return {
    schema_version: "mathcase-visitor-case-v2",
    title: "Lean check from the MathCase board",
    statement: state.claim,
    working_notes: notes,
    formal_target: run.statement,
    theorem_name: "mathcase_pipeline_claim",
    filename: "MathCaseLeanCheck.lean",
    source: run.source,
    receipt: null,
    local_lean_check: {
      helper_schema: report.schema,
      verdict: report.verdict,
      proposed_target: report.statement,
      proposed_target_sha256: report.statementSha256,
      source_sha256: run.sourceSha256,
      lean_version: report.leanVersion,
      lake_manifest_sha256: report.lakeManifestSha256 || null,
      checked_at_utc: report.checkedAt,
      exit_code: run.exitCode,
      axioms: run.axioms,
      checked_output: run.output,
      seconds: run.seconds,
      interpretation
    },
    exported_at_utc: new Date().toISOString()
  };
}

function leanHelperRemembered() {
  try { return localStorage.getItem(leanHelperKey) === "on"; } catch { return false; }
}

function rememberLeanHelper(on) {
  try {
    if (on) localStorage.setItem(leanHelperKey, "on");
    else localStorage.removeItem(leanHelperKey);
  } catch { /* storage is optional */ }
}

function renderLeanVerdict(statement) {
  const badge = elements["pipeline-lean-verdict"];
  if (!badge) return;
  const report = statement ? leanVerdicts.get(statement) : null;
  const run = acceptedLeanRun(report);
  elements["pipeline-lean-download"].hidden = !run;
  elements["pipeline-lean-download-status"].textContent = "";
  badge.hidden = !report;
  badge.className = "pipeline-lean-verdict";
  // Once Lean has answered, the card's own check button has nothing left to do.
  if (elements["pipeline-answer-actions"]) {
    elements["pipeline-answer-actions"].hidden = Boolean(run) || !active()?.pipeline?.formalTarget;
  }
  if (!report) { badge.textContent = ""; return; }
  const axioms = run?.axioms?.length ? run.axioms.join(", ") : "none";
  const facts = `${report.leanVersion || "Lean"} on your computer · ${run?.seconds ?? "?"} s · axioms: ${axioms} · no sorryAx`;
  if (run && report.verdict === "LEAN_PROVED") {
    badge.classList.add("is-proved");
    badge.textContent = `✓ Lean proved the exact statement behind this answer. ${facts}`;
  } else if (run && report.verdict === "LEAN_DISPROVED") {
    badge.classList.add("is-disproved");
    badge.textContent = `✗ Lean proved the statement is false (it proved the opposite). ${facts}`;
  } else {
    badge.classList.add("is-open");
    badge.textContent = report.verdict === "LEAN_TIMED_OUT"
      ? "Lean ran out of time before deciding. Try again, or check it in the online editor."
      : "Lean could not prove the statement or its opposite with norm_num. Treat the answer as unchecked.";
  }
}

async function checkWithLocalLean({ automatic = false } = {}) {
  const statement = active()?.pipeline?.formalTarget || "";
  const status = elements["pipeline-local-status"];
  const button = elements["pipeline-local-check"];
  if (!statement || !status || leanCheckRunning === statement) return;
  if (leanVerdicts.has(statement)) {
    renderLeanVerdict(statement);
    status.textContent = "Already checked during this visit. The verdict is in the answer card.";
    return;
  }
  leanCheckRunning = statement;
  button.disabled = true;
  const started = Date.now();
  const tick = () => {
    const seconds = Math.round((Date.now() - started) / 1000);
    status.textContent = `Lean is checking on your computer… ${seconds} s. The first check loads Mathlib and can take a few minutes.`;
  };
  tick();
  const timer = setInterval(tick, 1000);
  try {
    const response = await fetch(leanHelperUrl + "/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ statement }),
      signal: AbortSignal.timeout(20 * 60 * 1000)
    });
    const report = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(report.error || `The helper answered with HTTP ${response.status}.`);
    if (report.statement !== statement) throw new Error("The helper checked a different statement, so its answer was ignored.");
    leanVerdicts.set(statement, report);
    rememberLeanHelper(true);
    status.textContent = report.cached
      ? "Done. The helper had already checked this statement."
      : `Done in ${Math.round((Date.now() - started) / 1000)} s. The verdict is in the answer card.`;
    if (active()?.pipeline?.formalTarget === statement) {
      renderLeanVerdict(statement);
      if (!automatic) elements["pipeline-lean-verdict"].scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  } catch (error) {
    const unreachable = error instanceof TypeError || error?.name === "TimeoutError";
    if (automatic) rememberLeanHelper(false);
    status.textContent = unreachable
      ? "The Lean helper isn't answering. Start it (see How to start the helper) and press Check with my Lean again."
      : error.message;
  } finally {
    clearInterval(timer);
    leanCheckRunning = "";
    button.disabled = false;
  }
}

async function startLocalPipeline() {
  if (pipelineRunning) return;
  const claim = elements["pipeline-claim"].value.trim();
  if (!claim) {
    elements["pipeline-status"].textContent = "Write the problem first, in your own words.";
    elements["pipeline-claim"].focus();
    return;
  }
  const button = elements["pipeline-run"];
  pipelineRunning = true;
  button.disabled = true;
  elements["pipeline-status"].textContent = "Reading the claim locally…";
  const startingCase = activeId;
  try {
    const state = await window.MathCasePipeline.start(claim);
    if (state && typeof state === "object") state.ranInThisBrowser = true;
    if (activeId !== startingCase || elements["pipeline-claim"].value.trim() !== claim) return;
    // Keep each problem in its own claim so an example or earlier work is never overwritten.
    let destination = active();
    const reusable = destination && !destination.pipeline && !isImportedPipeline(destination.pipeline)
      && !destination.statement.trim() && !destination.source.trim();
    if (!reusable) {
      destination = newCase();
      save(destination);
      activeId = destination.id;
    }
    const shortTitle = claim.replace(/\s+/gu, " ").split(/(?<=[.?!])\s/u)[0].slice(0, 60);
    const changes = {
      title: destination.titleLocked ? destination.title : shortTitle,
      titleLocked: Boolean(destination.titleLocked),
      statement: claim,
      pipeline: state,
      savedAt: new Date().toISOString()
    };
    if (state.status === "READY_FOR_LEAN_CHECK") {
      changes.formalTarget = state.formalTarget;
      changes.theoremName = "mathcase_pipeline_claim";
      changes.source = state.leanSource;
    } else {
      changes.formalTarget = "";
      changes.theoremName = "";
      changes.source = "";
    }
    updateCase(activeId, changes);
    openCase(activeId);
    renderPipeline(state);
    elements["pipeline-answer-headline"].focus({ preventScroll: true });
    elements["pipeline-result"].scrollIntoView({ block: "start", behavior: "smooth" });
  } catch (error) {
    elements["pipeline-status"].textContent = error?.message || "The local pipeline could not start.";
  } finally {
    pipelineRunning = false;
    button.disabled = false;
  }
}

async function appendPipelineEvent(type) {
  const item = active();
  const current = item?.pipeline;
  if (!current) {
    elements["pipeline-status"].textContent = "Start a pipeline before adding a result or issue.";
    return;
  }
  const note = elements["pipeline-note"].value.trim();
  if ((type === "add_result" || type === "report_issue") && !note) {
    elements["pipeline-note"].focus();
    elements["pipeline-status"].textContent = "Write the result or issue first.";
    return;
  }
  const next = JSON.parse(JSON.stringify(current));
  const event = { type, iteration: next.iteration || 0 };
  if (note) {
    event.note = note;
    event.noteSha256 = await window.MathCasePipeline.digest(note);
  }
  next.events = Array.isArray(next.events) ? next.events : [];
  next.events.push(event);
  next.status = type === "add_result" ? "USER_RESULT_ATTACHED"
    : type === "report_issue" ? "DEBUG_REVIEW" : "EXPLANATION_READY";
  updateCase(activeId, { pipeline: next });
  elements["pipeline-note"].value = "";
  renderPipeline(next);
  const continuation = document.getElementById("pipeline-continue-details");
  if (continuation) continuation.open = true;
}

function decodePipelineShare() {
  const prefix = "#pipeline=";
  if (!location.hash.startsWith(prefix)) return null;
  const token = location.hash.slice(prefix.length).replace(/-/gu, "+").replace(/_/gu, "/");
  if (!token || token.length > 12000) return null;
  try {
    const padded = token + "=".repeat((4 - token.length % 4) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    if (!parsed || typeof parsed.claim !== "string" || parsed.claim.length > 4000) return null;
    // Only the claim is taken from the link. Any verdict, teaching, target or
    // Lean text in it is ignored: the board re-runs the claim itself.
    return sharedNotChecked(parsed.claim);
  } catch { return null; }
}

function isImportedPipeline(state) {
  return state?.events?.[0]?.type === "shared_link_opened";
}

function pipelineShareIdentity(state) {
  // A shared link names a question and nothing else, so the question is its identity.
  return JSON.stringify(["shared-question", state.claim]);
}

// Run the shared claim in this board's own engine and show only that result.
// If the engine does not load or the run fails, the question stays "not checked yet".
async function recheckSharedPipeline(id, claim, hash, origin = "link") {
  const status = elements["pipeline-status"];
  const button = elements["pipeline-recheck-button"];
  const cardStatus = elements["pipeline-recheck-status"];
  const say = (text) => {
    if (status) status.textContent = text;
    if (cardStatus) cardStatus.textContent = text;
  };
  say("Checking the question in this browser…");
  if (button) button.disabled = true;
  let fresh;
  try { fresh = await window.MathCasePipeline.start(claim); } catch { fresh = null; }
  if (button) button.disabled = false;
  if ((hash !== undefined && location.hash !== hash) || activeId !== id) return;
  if (!fresh || fresh.status === "ENGINE_UNAVAILABLE") {
    say("Not checked yet: the browser engine did not load.");
    return;
  }
  const item = cases.get(id);
  if (!item) return;
  const state = {
    ...fresh, rechecked: true, ranInThisBrowser: true, claim,
    claimSha256: fresh.claimSha256 || item.pipeline?.claimSha256 || "",
    events: [{ type: notCheckedWording[origin][2], iteration: 0 }, ...(Array.isArray(fresh.events) ? fresh.events : []),
      ...(item.pipeline?.events || []).slice(1).filter((event) => event.type !== notCheckedWording[origin][2] && event.note)]
  };
  const changes = { pipeline: state, savedAt: new Date().toISOString() };
  if (state.status === "READY_FOR_LEAN_CHECK" && !item.formalTarget && !item.source.trim()) {
    changes.formalTarget = state.formalTarget;
    changes.theoremName = "mathcase_pipeline_claim";
    changes.source = state.leanSource;
  }
  updateCase(id, changes);
  renderCases();
  renderPipeline(state);
}

elements["pipeline-recheck-button"]?.addEventListener("click", () => {
  const item = active();
  const run = item?.pipeline;
  if (!run?.sharedNotChecked || typeof run.claim !== "string" || !run.claim.trim()) return;
  void recheckSharedPipeline(item.id, run.claim, undefined, run.notCheckedOrigin || "link");
});

async function openPipelineShare(shared, hash) {
  const identity = pipelineShareIdentity(shared);
  let id;
  try {
    const [linkDigest, claimDigest] = await Promise.all([
      window.MathCasePipeline.digest(identity), window.MathCasePipeline.digest(shared.claim)
    ]);
    id = "pipeline-" + linkDigest;
    shared.claimSha256 = claimDigest;
  } catch { /* The draft still opens when hashing is unavailable. */ }
  if (location.hash !== hash) return;

  // Older imports used random IDs. Reopen their saved draft, including notes.
  let item = cases.get(id) || [...cases.values()].find(candidate =>
    isImportedPipeline(candidate.pipeline) && pipelineShareIdentity(candidate.pipeline) === identity);
  if (!item) {
    item = newCase("Pipeline: " + shared.claim.slice(0, 56), shared.claim, "", "PipelineClaim.lean");
    if (id) item.id = id;
    item.pipeline = shared;
    save(item);
  }
  openCase(item.id, true);
  elements["board"].scrollIntoView({ block: "start" });
  void recheckSharedPipeline(item.id, shared.claim, hash);
}

function openLinkedPipeline() {
  const shared = decodePipelineShare();
  if (!shared) return false;
  void openPipelineShare(shared, location.hash);
  return true;
}

async function compareFractionReceipt() {
  const revision = ++fractionComparison;
  const receipt = active()?.fractionReceipt;
  elements["board-start"].hidden = Boolean(receipt || active()?.pipeline);
  elements["copy-fraction-link"].disabled = true;
  elements["fraction-link-status"].textContent = "";
  elements["fraction-result"].hidden = !receipt;
  elements["download-fraction"].disabled = true;
  elements["fraction-calculation"].hidden = true;
  if (!receipt) return;

  elements["fraction-equation"].textContent = "";
  elements["fraction-verdict"].textContent = "Checking the fraction receipt…";
  try {
    const result = await MathCaseFractionReceipt.verify(receipt);
    if (revision !== fractionComparison) return;
    const matches = result.receipt.verdict === "IDENTITY_VERIFIED";
    elements["fraction-equation"].textContent = result.statement;
    elements["fraction-verdict"].textContent = matches
      ? "Verified. Both sides equal " + result.target + "."
      : "Does not match. The three terms add up to " + result.sum + ". The target is " + result.target + ".";
    elements["fraction-cross-products"].textContent = "After cross-multiplying: " +
      result.left + (matches ? " = " : " ≠ ") + result.right;
    elements["fraction-fingerprint"].textContent = result.receipt.receipt_sha256;
    elements["download-fraction"].disabled = false;
    elements["copy-fraction-link"].disabled = false;
    elements["fraction-calculation"].hidden = false;
  } catch {
    if (revision === fractionComparison) {
      elements["fraction-verdict"].textContent = "The saved fraction receipt could not be verified.";
    }
  }
}

async function compareTarget() {
  const revision = ++targetComparison;
  const target = active()?.formalTarget || "";
  if (!target.trim()) {
    elements["target-hash"].textContent = "Not set";
    return;
  }
  try {
    const digest = await sourceDigest(target);
    if (revision === targetComparison) elements["target-hash"].textContent = digest;
  } catch {
    if (revision === targetComparison) elements["target-hash"].textContent = "Unavailable outside HTTPS or localhost";
  }
}

function addCase(item, focusTarget = elements["case-title"]) {
  save(item);
  openCase(item.id);
  focusTarget.focus();
}

function receiptFields(data) {
  if (!data || typeof data.status !== "string" || !Object.hasOwn(outcomes, data.status) ||
      typeof data.source_sha256 !== "string" || !/^[0-9a-f]{64}$/i.test(data.source_sha256)) {
    throw new Error("Choose a receipt generated by scripts/check_visitor_case.py.");
  }
  if (data.schema_version === "mathcase-visitor-lean-check-v2" && data.scope === "target_and_axioms") {
    for (const field of ["statement_sha256", "formal_target_sha256", "generated_input_sha256"]) {
      if (typeof data[field] !== "string" || !/^[0-9a-f]{64}$/i.test(data[field])) {
        throw new Error("The target-bound receipt is missing a required input digest.");
      }
    }
    if (typeof data.theorem_name !== "string" || typeof data.generated_target_name !== "string" ||
        !Array.isArray(data.axiom_names) ||
        !data.axiom_names.every((name) => typeof name === "string")) {
      throw new Error("The target-bound receipt is missing its theorem names or axiom list.");
    }
    for (const field of ["stdout_sha256", "stderr_sha256"]) {
      if (typeof data[field] !== "string" || !/^[0-9a-f]{64}$/i.test(data[field])) {
        throw new Error("The target-bound receipt is missing an output digest.");
      }
    }
    if ((data.status === "target_accepted" && data.exit_code !== 0) ||
        (data.status === "target_rejected" && (!Number.isInteger(data.exit_code) || data.exit_code === 0))) {
      throw new Error("The target status does not agree with the recorded Lean exit code.");
    }
    return {
      schema_version: data.schema_version,
      scope: data.scope,
      status: data.status,
      exit_code: Number.isInteger(data.exit_code) ? data.exit_code : null,
      source_sha256: data.source_sha256.toLowerCase(),
      statement_sha256: data.statement_sha256.toLowerCase(),
      formal_target_sha256: data.formal_target_sha256.toLowerCase(),
      theorem_name: data.theorem_name,
      generated_target_name: data.generated_target_name,
      generated_input_sha256: data.generated_input_sha256.toLowerCase(),
      stdout_sha256: data.stdout_sha256.toLowerCase(),
      stderr_sha256: data.stderr_sha256.toLowerCase(),
      axiom_names: data.axiom_names.slice(0, 200),
      axiom_audit_status: data.axiom_audit_status === "reported" ? "reported" : "unavailable",
      receipt_file_sha256: typeof data.receipt_file_sha256 === "string" && /^[0-9a-f]{64}$/i.test(data.receipt_file_sha256)
        ? data.receipt_file_sha256.toLowerCase() : "",
      diagnostics: receiptDiagnostics(data)
    };
  }
  if (data.schema_version !== "mathcase-visitor-lean-check-v1" || data.scope !== "compiler_only") {
    throw new Error("Choose a MathCase visitor receipt, not an unrelated JSON file.");
  }
  return {
    schema_version: data.schema_version,
    scope: data.scope,
    status: data.status,
    source_sha256: data.source_sha256.toLowerCase(),
    receipt_file_sha256: typeof data.receipt_file_sha256 === "string" && /^[0-9a-f]{64}$/i.test(data.receipt_file_sha256)
      ? data.receipt_file_sha256.toLowerCase() : "",
    diagnostics: receiptDiagnostics(data)
  };
}

function receiptDiagnostics(data) {
  const output = [];
  for (const field of ["stdout", "stderr", "error"]) {
    const value = data[field];
    if (typeof value === "string" && value) {
      const limit = 8192;
      output.push(field + "\n" + value.slice(0, limit) + (value.length > limit ? "\n[output truncated]" : ""));
    }
  }
  return output.join("\n\n");
}

function normalizeStoredReceipt(data) {
  if (!data || typeof data !== "object") return null;
  if (data.schema_version) {
    try { return receiptFields(data); } catch { return null; }
  }
  // Older case exports stored only a status, source digest, and short diagnostics.
  if (typeof data.status === "string" && Object.hasOwn(outcomes, data.status) &&
      typeof data.digest === "string" && /^[0-9a-f]{64}$/i.test(data.digest)) {
    return {
      schema_version: "mathcase-visitor-imported-receipt-v0",
      scope: "source_only",
      status: data.status,
      source_sha256: data.digest.toLowerCase(),
      diagnostics: typeof data.diagnostics === "string" ? data.diagnostics.slice(0, 8192) : ""
    };
  }
  return null;
}

async function sourceDigest(source) {
  const bytes = new TextEncoder().encode(source);
  return byteDigest(bytes);
}

async function byteDigest(bytes) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function compareReceipt() {
  const revision = ++comparison;
  const item = active();
  const receipt = item.receipt;
  confirmedReceipt = null;
  updateClaimReview();
  elements["receipt-panel"].hidden = !receipt;
  if (!receipt) return;
  elements.diagnostics.textContent = receipt.diagnostics || "";
  elements["diagnostics-panel"].hidden = !receipt.diagnostics;
  elements["receipt-hash"].textContent = receipt.receipt_file_sha256 || "Raw receipt-file hash was not retained in this saved case.";
  elements["receipt-exit-code"].textContent = Number.isInteger(receipt.exit_code) ? String(receipt.exit_code) : "Not available";
  elements["receipt-axioms"].textContent = receipt.axiom_audit_status === "reported"
    ? "[" + receipt.axiom_names.join(", ") + "]"
    : "Not reported by this receipt";
  elements["receipt-theorem"].textContent = receipt.theorem_name || "Source only";
  elements["generated-input-hash"].textContent = receipt.generated_input_sha256 || "Not bound by this receipt";
  elements["stdout-hash"].textContent = receipt.stdout_sha256 || "Not bound by this receipt";
  elements["stderr-hash"].textContent = receipt.stderr_sha256 || "Not bound by this receipt";
  elements["source-hash"].textContent = "Computing…";
  elements["target-hash-current"].textContent = "Computing…";
  elements["statement-hash-current"].textContent = "Computing…";
  elements["receipt-status"].textContent = "Comparing the current source…";
  // Fix the exact values being hashed now, so the confirmation below describes
  // the bytes that were compared and nothing read after the wait.
  const hashed = { source: item.source, formalTarget: item.formalTarget || "", statement: item.statement || "", theoremName: item.theoremName || "" };
  try {
    const [sourceHash, targetHash, statementHash] = await Promise.all([
      sourceDigest(hashed.source), sourceDigest(hashed.formalTarget), sourceDigest(hashed.statement)
    ]);
    if (revision !== comparison) return;
    elements["source-hash"].textContent = sourceHash;
    elements["target-hash-current"].textContent = targetHash;
    elements["statement-hash-current"].textContent = statementHash;
    const sourceMatches = sourceHash === receipt.source_sha256;
    const targetMatches = receipt.scope !== "target_and_axioms" || targetHash === receipt.formal_target_sha256;
    const statementMatches = receipt.scope !== "target_and_axioms" || statementHash === receipt.statement_sha256;
    const nameMatches = receipt.scope !== "target_and_axioms" || hashed.theoremName === receipt.theorem_name;
    if (sourceMatches && targetMatches && statementMatches && nameMatches) {
      confirmedReceipt = receiptSnapshot({ ...item, ...hashed, receipt });
      updateClaimReview();
    }
    if (!sourceMatches || !targetMatches || !statementMatches || !nameMatches) {
      const changed = [];
      if (!sourceMatches) changed.push("proof source");
      if (!targetMatches) changed.push("Lean proposition");
      if (!statementMatches) changed.push("plain-language claim");
      if (!nameMatches) changed.push("theorem name");
      elements["receipt-status"].textContent = "Receipt does not match the current " + changed.join(", ") + ". Check the saved bytes again.";
      return;
    }
    if (receipt.scope === "target_and_axioms") {
      const accepted = receipt.status === "target_accepted";
      const sorryWarning = receipt.axiom_names.includes("sorryAx")
        ? " The receipt lists sorryAx, so treat this as unfinished rather than a completed proof."
        : "";
      const auditWarning = receipt.axiom_audit_status !== "reported"
        ? " The axiom audit is unavailable; do not treat this as an axiom-clean result."
        : "";
      elements["receipt-status"].textContent = accepted
        ? "Lean accepted the exact formal target for these source bytes. A person still checks that the plain statement means this proposition. Reported axioms: " + elements["receipt-axioms"].textContent + "." + sorryWarning + auditWarning
        : "The receipt matches these exact bytes; it reports " + outcomes[receipt.status] + ". Read the preserved diagnostics before changing the proof.";
    } else {
      elements["receipt-status"].textContent = "This older receipt matches the source only and reports " + outcomes[receipt.status] + ". It does not bind the claim, target, or axiom list.";
    }
  } catch {
    if (revision !== comparison) return;
    elements["source-hash"].textContent = "Unavailable";
    elements["receipt-status"].textContent = "Digest comparison is unavailable. Open MathCase on HTTPS or localhost to compare the file.";
  }
}

function restore() {
  let selection;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(prefix)) continue;
      try {
        const item = readCase(localStorage.getItem(key));
        if (item && key === prefix + item.id) cases.set(item.id, item);
      } catch { /* Other saved cases remain usable. */ }
    }
    selection = localStorage.getItem(selectionKey);
  } catch { /* Save reports when the browser restricts storage. */ }
  if (openLinkedPipeline()) return;
  const params = new URLSearchParams(location.search);
  let pendingQuestion = "";
  try {
    pendingQuestion = sessionStorage.getItem("mathcase.visitor.pending-question.v1") || "";
    sessionStorage.removeItem("mathcase.visitor.pending-question.v1");
  } catch { /* Manual entry remains available when browser storage is denied. */ }
  const carried = pendingQuestion || legacyQuestion;
  const question = carried.length <= 4000 ? carried.trim() : "";
  if (question && elements["pipeline-claim"]) {
    elements["pipeline-claim"].value = question;
    elements["pipeline-entry"]?.setAttribute("open", "");
    elements["pipeline-claim"].scrollIntoView({ block: "center" });
    elements["pipeline-claim"].focus({ preventScroll: true });
    void startLocalPipeline();
    return;
  }
  const starterID = params.get("starter");
  if (!location.hash.startsWith("#fraction-receipt=") && Object.hasOwn(starters, starterID)) {
    const starter = starters[starterID];
    const existing = [...cases.values()].find((candidate) =>
      candidate.filename === starter.filename && candidate.statement === starter.statement &&
      candidate.formalTarget === starter.formalTarget && candidate.theoremName === starter.theoremName &&
      candidate.source === starter.source);
    const item = existing || newCase(starter.title, starter.statement, starter.source,
      starter.filename, starter.formalTarget, starter.theoremName);
    if (!existing) save(item);
    history.replaceState(null, "", location.pathname + "#case-title");
    openCase(item.id);
    elements["case-title"].scrollIntoView({ block: "start" });
    return;
  }
  if (!cases.size) {
    const starter = newCase(starters.counterexample.title, starters.counterexample.statement,
      starters.counterexample.source, starters.counterexample.filename,
      starters.counterexample.formalTarget, starters.counterexample.theoremName);
    save(starter);
  }
  openCase(cases.has(selection) ? selection : cases.keys().next().value);
}

elements["new-case"].addEventListener("click", () => addCase(newCase(), elements["pipeline-claim"]));
elements["start-new-case"]?.addEventListener("click", () => addCase(newCase(), elements["pipeline-claim"]));
elements["start-arithmetic"]?.addEventListener("click", () => {
  elements["pipeline-claim"].value = "What is 2 + 2?";
  elements["pipeline-entry"]?.setAttribute("open", "");
  elements["pipeline-claim"].focus();
  void startLocalPipeline();
});
elements["start-formalize"]?.addEventListener("click", () => {
  const tools = elements["proof-tools"];
  if (tools) tools.open = true;
  elements["copy-formalization"]?.click();
});
elements["pipeline-run"]?.addEventListener("click", startLocalPipeline);
elements["pipeline-claim"]?.addEventListener("input", () => {
  if (!elements["pipeline-result"].hidden) {
    elements["pipeline-result"].hidden = true;
    elements["pipeline-status"].textContent = "Question edited. Check it again for an updated answer.";
  }
});
elements["pipeline-claim"]?.addEventListener("keydown", (event) => {
  if (!event.isComposing && (event.ctrlKey || event.metaKey) && event.key === "Enter") {
    event.preventDefault();
    startLocalPipeline();
  }
});
elements["pipeline-add-result"]?.addEventListener("click", () => appendPipelineEvent("add_result"));
elements["pipeline-report-issue"]?.addEventListener("click", () => appendPipelineEvent("report_issue"));
elements["pipeline-explain"]?.addEventListener("click", () => appendPipelineEvent("request_explanation"));
elements["pipeline-copy-source"]?.addEventListener("click", async () => {
  const source = active()?.pipeline?.leanSource || "";
  if (!source) return;
  try {
    await navigator.clipboard.writeText(source);
    elements["pipeline-status"].textContent = "Lean code copied.";
  } catch {
    elements["pipeline-status"].textContent = "Copy didn't work here. Open Full explanation and technical details and select the Lean file.";
  }
});
elements["pipeline-answer-check"]?.addEventListener("click", () => {
  if (leanHelperRemembered()) checkWithLocalLean();
  else elements["pipeline-open-lean"].click();
});
elements["pipeline-local-check"]?.addEventListener("click", () => checkWithLocalLean());
elements["download-lean-check"]?.addEventListener("click", async () => {
  const state = active()?.pipeline;
  if (!state) return;
  const status = elements["pipeline-lean-download-status"];
  try {
    const packet = await leanCheckPacket(state, leanVerdicts.get(state.formalTarget));
    downloadText("MathCaseLeanCheck.mathcase.json", JSON.stringify(packet, null, 2) + "\n", "application/json;charset=utf-8");
    status.textContent = "Check saved.";
  } catch (error) {
    status.textContent = error.message;
  }
});
elements["pipeline-lean-download"]?.querySelector("a").addEventListener("click", () => {
  elements["proof-tools"].open = true;
  elements["local-check"].open = true;
});
elements["pipeline-open-lean"]?.addEventListener("click", () => {
  const item = active();
  if (!item?.pipeline?.leanSource) return;
  openPipelineEditor();
});
elements.cases.addEventListener("click", (event) => {
  const head = event.target.closest("button[data-group]");
  if (head) {
    sidebarGroupOpen.set(head.dataset.group, head.getAttribute("aria-expanded") !== "true");
    renderCases();
    document.querySelector(`button[data-group="${CSS.escape(head.dataset.group)}"]`)?.focus();
    return;
  }
  const remove = event.target.closest("button[data-remove-id]");
  if (remove) {
    const target = cases.get(remove.dataset.removeId);
    if (target && window.confirm(`Remove “${visibleName(target)}” from this browser? This cannot be undone.`)) {
      removeCase(target.id);
    }
    return;
  }
  if (event.target.closest("#cases-clear")) {
    if (window.confirm("Clear this board? This removes every saved question from this browser and cannot be undone. Other browsers and devices are not affected.")) {
      clearBoard();
    }
    return;
  }
  const button = event.target.closest("button[data-case-id]");
  if (!button) return;
  openCase(button.dataset.caseId);
  elements["case-title"].focus();
});
elements["cases-toggle"]?.addEventListener("click", () => {
  sidebarDrawerOpen = !sidebarDrawerOpen;
  renderCases();
});

elements["case-title"].addEventListener("input", () => {
  updateCase(activeId, { title: elements["case-title"].value, titleLocked: true, filename: "" });
  renderCases();
  updateActions();
});
elements["working-notes"].addEventListener("input", () => {
  updateCase(activeId, { notes: elements["working-notes"].value });
});

elements.statement.addEventListener("input", () => {
  updateCase(activeId, { statement: elements.statement.value });
  renderCases();
  updateActions();
});
elements["add-claim-outline"].addEventListener("click", () => {
  const outline = "I want to prove a statement about [objects].\nAssumptions: [what is given].\nConclusion: [what should follow].";
  const existing = elements.statement.value.trimEnd();
  const next = existing ? existing + "\n\n" + outline : outline;
  elements.statement.value = next;
  elements.statement.dispatchEvent(new Event("input", { bubbles: true }));
  const selectionStart = next.indexOf("[objects]");
  elements.statement.focus();
  elements.statement.setSelectionRange(selectionStart, selectionStart + "[objects]".length);
});
elements["formal-target"].addEventListener("input", () => {
  updateCase(activeId, { formalTarget: elements["formal-target"].value });
  compareTarget();
  updateActions();
});
elements["theorem-name"].addEventListener("input", () => {
  updateCase(activeId, { theoremName: elements["theorem-name"].value });
  updateActions();
  compareReceipt();
});
elements.lean.addEventListener("input", () => {
  const previous = active().source;
  const edited = elements.lean.value;
  // Textareas normalize newlines. Retain CRLF for files imported from Windows.
  const source = previous.includes("\r\n") && !/(^|[^\r])\n/.test(previous)
    ? edited.replace(/\n/g, "\r\n")
    : edited;
  updateCase(activeId, { source });
  updateActions();
  compareReceipt();
});

elements["import-source"].addEventListener("click", () => elements["source-file"].click());
elements["source-file"].addEventListener("change", async () => {
  const file = elements["source-file"].files[0];
  elements["source-file"].value = "";
  if (!file) return;
  try {
    // Keep a UTF-8 BOM in the file contents for byte-exact export and checking.
    const source = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
    addCase(newCase(file.name.replace(/\.lean$/i, ""), "", source, file.name));
  } catch {
    report("Could not read this file as UTF-8 Lean source.", true);
  }
});

elements.download.addEventListener("click", () => {
  const item = active();
  const url = URL.createObjectURL(new Blob([item.source], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename(item);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  elements["case-export-status"].textContent = "Lean source download prepared.";
});

function downloadText(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

elements["export-case"].addEventListener("click", () => {
  const item = active();
  const packet = {
    schema_version: "mathcase-visitor-case-v2",
    id: item.id,
    title: item.title,
    statement: item.statement,
    working_notes: item.notes,
    formal_target: item.formalTarget || "",
    theorem_name: item.theoremName || "",
    source: item.source,
    filename: filename(item),
    receipt: item.receipt || null,
    ...(item.pipeline ? { pipeline: item.pipeline } : {}),
    ...(item.fractionReceipt ? { fraction_receipt: item.fractionReceipt } : {}),
    exported_at_utc: new Date().toISOString()
  };
  downloadText(filename(item).replace(/\.lean$/i, "") + ".mathcase.json", JSON.stringify(packet, null, 2) + "\n", "application/json;charset=utf-8");
  elements["case-export-status"].textContent = "Claim file saved with your notes, proof draft, and any attached receipt.";
});

elements["import-case"].addEventListener("click", () => elements["case-file"].click());
elements["case-file"].addEventListener("change", async () => {
  const file = elements["case-file"].files[0];
  elements["case-file"].value = "";
  if (!file) return;
  if (file.size > maxCaseBytes) { report("Case import is limited to 4 MiB.", true); return; }
  try {
    const packet = JSON.parse(await file.text());
    if (!new Set(["mathcase-visitor-case-v1", "mathcase-visitor-case-v2"]).has(packet?.schema_version) ||
        typeof packet.title !== "string" || typeof packet.statement !== "string" ||
        typeof packet.formal_target !== "string" || typeof packet.source !== "string" ||
        (Object.hasOwn(packet, "working_notes") && (typeof packet.working_notes !== "string" || packet.working_notes.length > 40000)) ||
        packet.title.length > 400 || packet.statement.length > 40000 ||
        packet.formal_target.length > 40000 || packet.source.length > 2 * 1024 * 1024) {
      throw new Error("unsupported-shape");
    }
    const item = newCase(packet.title, packet.statement, packet.source,
      typeof packet.filename === "string" ? packet.filename : "ImportedCase.lean", packet.formal_target,
      typeof packet.theorem_name === "string" ? packet.theorem_name : "");
    item.notes = packet.working_notes || "";
    // A file contributes the person's own content and, from a pipeline, only its
    // claim; the board re-runs the claim. A Lean receipt cannot be replayed in
    // a browser, so it is not kept: it would show a verdict nothing here produced.
    const droppedReceipt = Boolean(packet.receipt);
    let claim = "";
    if (packet.pipeline && typeof packet.pipeline === "object" && typeof packet.pipeline.claim === "string" &&
        packet.pipeline.claim.trim() && packet.pipeline.claim.length <= 4000) {
      claim = packet.pipeline.claim;
      item.pipeline = sharedNotChecked(claim, "", [], "file");
    }
    if (Object.hasOwn(packet, "fraction_receipt")) {
      item.fractionReceipt = (await MathCaseFractionReceipt.verify(packet.fraction_receipt)).receipt;
    }
    addCase(item);
    report("Imported as a new local case. Nothing in the file was executed." +
      (droppedReceipt ? " A Lean receipt in the file was not kept because this page cannot replay it; run the check command to attach your own." : "") +
      (claim ? " The question is being checked again in this browser." : ""));
    if (claim) void recheckSharedPipeline(item.id, claim, undefined, "file");
  } catch {
    report("Could not import this file as a MathCase case packet.", true);
  }
});

async function openFractionReceipt(value, expectedHash) {
  const { receipt, statement } = await MathCaseFractionReceipt.verify(value);
  if (expectedHash !== undefined && location.hash !== expectedHash) return;
  const id = "fraction-" + receipt.receipt_sha256;
  if (cases.has(id)) {
    updateCase(id, { fractionReceipt: receipt });
  } else {
    const label = receipt.verdict === "IDENTITY_VERIFIED" ? "Equal fractions" : "Unequal fractions";
    const item = newCase(label + " · 4/" + receipt.n, statement);
    save({ ...item, id, fractionReceipt: receipt });
  }
  history.replaceState(null, "", location.pathname + MathCaseFractionReceipt.fragment(receipt));
  openCase(id, true);
  elements["fraction-result-title"].focus({ preventScroll: true });
  elements["fraction-result"].scrollIntoView({ block: "start" });
}

function fractionStatus(message = "", error = false) {
  elements["fraction-open-status"].textContent = message;
  elements["fraction-open-status"].classList.toggle("error", error);
}

async function openLinkedFractionReceipt() {
  if (!location.hash.startsWith("#fraction-receipt=")) return;
  const hash = location.hash;
  try {
    await openFractionReceipt(MathCaseFractionReceipt.fromFragment(hash), hash);
  } catch (error) {
    if (location.hash !== hash) return;
    elements["fraction-result"].hidden = true;
    const detail = error instanceof Error && error.userMessage && error.message
      ? " " + error.message
      : " The receipt link is damaged and cannot be read.";
    fractionStatus("This fraction receipt link could not be verified." + detail, true);
    elements["fraction-open-status"].scrollIntoView({ block: "center" });
  }
}

elements["import-fraction"].addEventListener("click", () => elements["fraction-file"].click());
elements["fraction-file"].addEventListener("change", async () => {
  const file = elements["fraction-file"].files[0];
  elements["fraction-file"].value = "";
  if (!file) return;
  try {
    if (file.size > 4096) throw new Error("Receipt is too large.");
    await openFractionReceipt(JSON.parse(await file.text()));
    fractionStatus();
  } catch {
    fractionStatus("This file could not be verified as a MathCase fraction receipt.", true);
  }
});
elements["copy-fraction-link"].addEventListener("click", async () => {
  const receipt = active()?.fractionReceipt;
  if (!receipt || elements["copy-fraction-link"].disabled) return;
  const link = new URL(location.pathname + MathCaseFractionReceipt.fragment(receipt), location.origin);
  history.replaceState(null, "", link.href);
  let message;
  try { await navigator.clipboard.writeText(link.href); message = "Receipt link copied."; }
  catch { message = "Copy the address from your browser to share this receipt."; }
  if (active()?.fractionReceipt === receipt) elements["fraction-link-status"].textContent = message;
});
elements["download-fraction"].addEventListener("click", () => {
  const receipt = active()?.fractionReceipt;
  if (receipt) downloadText("fraction-" + receipt.n + ".receipt.json",
    JSON.stringify(receipt, null, 2) + "\n", "application/json;charset=utf-8");
});
window.addEventListener("hashchange", openLinkedFractionReceipt);
window.addEventListener("hashchange", openLinkedPipeline);

function editorUrl(item = active()) {
  let source = item.source;
  if (targetBindingReady(item)) {
    const binding = "MathCaseWorkbenchTarget_" + item.id.replace(/[^A-Za-z0-9_]/g, "_");
    source += "\n\n-- Generated by MathCase to check the exact proposition above.\n" +
      "theorem " + binding + " : (" + item.formalTarget + ") := by\n  exact " + item.theoremName.trim() +
      "\n#print axioms " + binding + "\n";
  }
  return "https://live.lean-lang.org/#code=" + encodeURIComponent(source);
}

function confirmEditorReplacement() {
  return !editorSession || window.confirm("Copy any edits made inside the external Lean editor back into My proof first. MathCase cannot see or save those edits. Close or replace this editor session?");
}

function closeEditor() {
  if (!confirmEditorReplacement()) return false;
  elements["live-frame"].replaceChildren();
  editorSession = null;
  elements["live-panel"].hidden = true;
  elements["live-panel"].open = false;
  elements["run-lean"].setAttribute("aria-expanded", "false");
  return true;
}

function editorItem(mode) {
  const item = active();
  if (mode !== "generated") return item;
  if (!item?.pipeline?.leanSource) return null;
  return { ...item, source: item.pipeline.leanSource,
    formalTarget: item.pipeline.formalTarget || "",
    theoremName: item.pipeline.formalTarget ? "mathcase_pipeline_claim" : "" };
}

function updateEditorStatus() {
  if (!editorSession) return;
  const item = editorItem(editorSession.mode);
  const current = item?.id === editorSession.caseId && editorUrl(item) === editorSession.url;
  elements["live-connection-status"].textContent = current
    ? `${editorSession.mode === "generated" ? "Generated example" : "My proof"} sent to live.lean-lang.org. Your saved proof, target and theorem name are unchanged. MathCase cannot see whether the remote worker connected or read its result. Its Lean version may differ from the local checker. Edits made only inside the editor must be copied back first.`
    : `This editor still contains the earlier ${editorSession.mode === "generated" ? "generated example" : "proof"} for “${editorSession.title}”. The board has changed. Copy external edits back before choosing a source or reloading. This is not a check of the current draft.`;
}

function loadEditor(mode = elements["lean-editor-source"].value || "draft", force = false) {
  const item = editorItem(mode);
  if (!item) {
    elements["lean-editor-source"].value = editorSession?.mode || "draft";
    elements["live-connection-status"].textContent = "This question has no generated Lean example. Choose My proof to open your saved code.";
    return false;
  }
  const url = editorUrl(item);
  const reuse = !force && editorSession?.caseId === item.id && editorSession.mode === mode && editorSession.url === url;
  if (!reuse && !confirmEditorReplacement()) {
    elements["lean-editor-source"].value = editorSession?.mode || "draft";
    return false;
  }
  elements["lean-editor-source"].value = mode;
  if ([elements["pipeline-answer-check"], elements["pipeline-open-lean"], elements["run-lean"]].includes(document.activeElement)) {
    editorOpener = document.activeElement;
  }
  elements["proof-tools"].open = true;
  if (!reuse) {
    const frame = document.createElement("iframe");
    frame.title = "External Lean editor · " + (mode === "generated" ? "Generated example" : "My proof") + " · " + visibleName(item);
    frame.referrerPolicy = "no-referrer";
    frame.src = url;
    elements["live-frame"].replaceChildren(frame);
    editorSession = { caseId: item.id, mode, url, title: visibleName(item) };
  }
  elements["live-panel"].hidden = false;
  elements["live-panel"].open = true;
  elements["run-lean"].setAttribute("aria-expanded", "true");
  updateEditorStatus();
  elements["live-panel"].querySelector("summary").focus();
  elements["live-panel"].scrollIntoView({ block: "nearest" });
  return true;
}

elements["live-panel"].addEventListener("toggle", () => {
  elements["run-lean"].setAttribute("aria-expanded", String(elements["live-panel"].open));
});
elements["run-lean"].addEventListener("click", () => {
  loadEditor("draft");
});
elements["retry-lean"].addEventListener("click", () => {
  loadEditor(elements["lean-editor-source"].value, true);
});

elements["lean-editor-source"].addEventListener("change", () => loadEditor());
elements["open-lean-tab"].addEventListener("click", () => {
  const item = editorItem(elements["lean-editor-source"].value);
  if (item) window.open(editorUrl(item), "_blank", "noopener,noreferrer");
});
elements["close-lean"].addEventListener("click", () => {
  if (closeEditor()) (editorOpener || elements["run-lean"]).focus();
});
elements["web-editor"].addEventListener("click", () => window.open(editorUrl(), "_blank", "noopener,noreferrer"));

async function copyPrompt(text, messages = {}) {
  const field = elements["ai-prompt"];
  const panel = elements["ai-panel"];
  panel.hidden = false;
  try {
    await navigator.clipboard.writeText(text);
    elements["copy-status"].textContent = messages.copied || "Prompt copied. Paste it into your AI, then review its proposal and paste the Lean source above.";
    return true;
  } catch {
    panel.open = true;
    field.focus();
    field.select();
    elements["copy-status"].textContent = messages.fallback || "Copy the selected prompt, then paste it into your AI.";
    return false;
  }
}

elements["copy-formalization"].addEventListener("click", async () => {
  const item = active();
  if (!item.statement.trim()) {
    elements["formalization-status"].textContent = "Write your claim in your own words first.";
    return;
  }
  const prompt = MathCaseLeanDraft.buildFormalizationPrompt({
    title: visibleName(item), statement: item.statement, source: item.source
  });
  elements["ai-prompt"].value = prompt;
  elements["ai-panel"].hidden = false;
  elements["ai-panel"].open = true;
  const copied = await copyPrompt(prompt, {
    copied: "Draft request copied. Paste it into an AI you choose. Compare its plain-English restatement and assumptions with your claim before using the Lean code. Nothing was sent automatically.",
    fallback: "The draft request is shown below. Copy it into an AI you choose. Nothing was sent automatically."
  });
  elements["formalization-status"].textContent = copied
    ? "Prompt copied. The AI will only propose a draft; Lean and your review are still needed."
    : "Prompt ready below. It has not been sent or checked.";
});

elements["make-starter"].addEventListener("click", () => {
  const item = active();
  if (!item.statement.trim()) {
    elements["formalization-status"].textContent = "Write the plain-language claim first.";
    return;
  }
  if (item.source.trim()) {
    elements["formalization-status"].textContent = "Proof code already exists. Download or copy it before replacing anything; the scaffold will not overwrite it.";
    return;
  }
  const currentName = item.theoremName.trim();
  const name = validLeanName(currentName) ? currentName : starterName(item.title);
  if (currentName !== name) {
    elements["theorem-name"].value = name;
    elements["theorem-name"].dispatchEvent(new Event("input", { bubbles: true }));
  }
  elements.lean.value = starterSource(item, name);
  elements.lean.dispatchEvent(new Event("input", { bubbles: true }));
  elements["formalization-status"].textContent = "Scaffold added. It is intentionally not your theorem; replace True with an exact proposition and review the translation before checking it.";
  elements.lean.focus();
});

elements["make-arithmetic"].addEventListener("click", () => {
  const item = active();
  if (!item.statement.trim()) {
    elements["formalization-status"].textContent = "Write the plain-language claim first.";
    return;
  }
  if (item.source.trim()) {
    elements["formalization-status"].textContent = "Proof code already exists. The arithmetic interpreter will not overwrite it.";
    return;
  }
  const parsed = parseConcreteNatEquality(item.statement);
  if (!parsed) {
    elements["formalization-status"].textContent = "This claim is outside the conservative arithmetic interpreter. Nothing was guessed; use the scaffold or enter the exact Lean target yourself.";
    return;
  }
  const currentName = item.theoremName.trim();
  const name = validLeanName(currentName) ? currentName : starterName(item.title);
  elements["formal-target"].value = parsed.formalTarget;
  elements["formal-target"].dispatchEvent(new Event("input", { bubbles: true }));
  elements["theorem-name"].value = name;
  elements["theorem-name"].dispatchEvent(new Event("input", { bubbles: true }));
  elements.lean.value = arithmeticSource(item, name, parsed);
  elements.lean.dispatchEvent(new Event("input", { bubbles: true }));
  elements["formalization-status"].textContent = "A closed natural-number equality was recognized. This is a candidate translation; review the target and run Lean before treating it as checked.";
  elements.lean.focus();
});

elements["copy-ai"].addEventListener("click", async () => {
  const item = active();
  if (!item.formalTarget.trim()) {
    elements["copy-status"].textContent = "Add the exact Lean proposition first. MathCase needs a fixed target before it can ask for a proof of the intended claim.";
    return;
  }
  const parts = [
    "Please propose a Lean 4 proof for the case below. Return a complete source file with a theorem declaration whose elaborated type is this exact proposition (allowing only binder notation or definitional equality, not a different claim). Preserve every hypothesis. Do not weaken, strengthen, or replace the target. Avoid sorry, admit, and added axioms. If you cannot prove this exact target, say so instead of changing it.",
    "Case title\n" + visibleName(item),
    "Case statement\n" + item.statement,
    "Exact Lean proposition to prove\n" + item.formalTarget,
    "Declaration name to prove that exact proposition\n" + (item.theoremName || "[not set]"),
    "Current Lean source\n" + item.source
  ];
  if (item.receipt?.diagnostics) {
    try {
      if (await sourceDigest(item.source) === item.receipt.digest) {
        parts.push("Compiler output from a visitor-supplied receipt with a matching source digest\n" + item.receipt.diagnostics);
      }
    } catch { /* The source and statement still form a complete prompt. */ }
  }
  if (active() !== item) return;
  const text = parts.join("\n\n");
  elements["ai-prompt"].value = text;
  await copyPrompt(text);
});
elements["copy-edited"].addEventListener("click", () => copyPrompt(elements["ai-prompt"].value));

elements["import-receipt"].addEventListener("click", () => elements["receipt-file"].click());
elements["receipt-file"].addEventListener("change", async () => {
  const id = activeId;
  const file = elements["receipt-file"].files[0];
  elements["receipt-file"].value = "";
  if (!file) return;
  if (file.size > maxCaseBytes) { report("Receipt import is limited to 4 MiB.", true); return; }
  try {
    const raw = new Uint8Array(await file.arrayBuffer());
    const rawText = new TextDecoder("utf-8", { fatal: true }).decode(raw);
    const receipt = receiptFields(JSON.parse(rawText));
    receipt.receipt_file_sha256 = await byteDigest(raw);
    updateCase(id, { receipt });
    if (id === activeId) {
      report();
      updateActions();
      compareReceipt();
    }
  } catch {
    if (id === activeId) report("Choose a valid JSON receipt generated by scripts/check_visitor_case.py.", true);
  }
});

window.addEventListener("storage", (event) => {
  if (!event.key?.startsWith(prefix) || !event.newValue) return;
  let item;
  try { item = readCase(event.newValue); } catch { return; }
  if (!item || event.key !== prefix + item.id || unsaved.has(item.id)) return;
  cases.set(item.id, item);
  updateEditorStatus();
  if (item.id === activeId) {
    const fields = [[elements["case-title"], item.title], [elements.statement, item.statement], [elements["working-notes"], item.notes], [elements["formal-target"], item.formalTarget || ""], [elements["theorem-name"], item.theoremName || ""], [elements.lean, item.source]];
    for (const [field, value] of fields) {
      if (field.value !== value.replace(/\r\n?/g, "\n")) field.value = value;
    }
    updateActions();
    compareReceipt();
    compareTarget();
    compareFractionReceipt();
    renderPipeline(item.pipeline || null);
  }
  renderCases();
});

elements["guide-level"].addEventListener("change", () => setGuideLevel(elements["guide-level"].value));
function setGuideLevel(value) {
  const level = new Set(["new", "math", "lean"]).has(value) ? value : "new";
  elements["guide-level"].value = level;
  for (const copy of document.querySelectorAll("[data-guide-level]")) {
    copy.hidden = copy.dataset.guideLevel !== level;
  }
  try { localStorage.setItem(guideLevelKey, level); } catch { /* Guidance still works for this visit. */ }
}
let savedGuideLevel = "new";
try { savedGuideLevel = localStorage.getItem(guideLevelKey) || "new"; } catch { /* Use beginner guidance. */ }
setGuideLevel(savedGuideLevel);
restore();
openLinkedFractionReceipt();
