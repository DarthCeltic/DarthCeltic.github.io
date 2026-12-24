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
const lastKeptKey = "mathcase.visitor.v1.last-kept";
const keepPreferenceKey = "mathcase.visitor.v1.keep-new-work";
let browserKeepEnabled = false;
try { browserKeepEnabled = localStorage.getItem(keepPreferenceKey) === "yes"; } catch { /* Default to temporary work. */ }
const guideLevelKey = "mathcase.visitor.v1.guide-level";
const maxCaseBytes = 4 * 1024 * 1024;
const cases = new Map();
const unsaved = new Set();
// Visit-local provenance, deliberately not restored from browser storage.
const checksThisVisit = new Set();
const receiptReplaysThisVisit = new Map();
let nativeReplayRunning = false;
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
let explanationRunning = false;
let editorSession = null;
let editorOpener = null;

function pipelineRunKey(id, run) {
  return JSON.stringify([id, run?.claim || "", run?.nativeReceipt || run?.receipt || null, run?.answer || null]);
}

function rerunAction(state) {
  if (!state || typeof state.claim !== "string" || !state.claim.trim()) return "";
  if (state.sharedNotChecked) return "Check it now";
  if (state.status === "ENGINE_UNAVAILABLE") return "Retry this check";
  return state.nativeReceipt || state.receipt || state.deterministicVerdict === "NATIVE_CHECKED"
    ? "Run this check again" : "";
}

function renderNativeReplay(state) {
  const panel = elements["pipeline-native-replay"];
  if (!panel) return;
  const receipt = state?.nativeReceipt;
  panel.hidden = !receipt || Boolean(state.sharedNotChecked);
  const button = elements["pipeline-native-replay-button"];
  if (button) button.disabled = nativeReplayRunning;
  const status = elements["pipeline-native-replay-status"];
  const key = JSON.stringify(receipt || null);
  if (status) status.textContent = receiptReplaysThisVisit.get(key) ||
    "Recomputes the recorded calculation using its registered checker. Opening a saved answer does not run this check.";
}

async function replayNativeReceipt() {
  const item = active();
  const receipt = item?.pipeline?.nativeReceipt;
  if (!receipt || item.pipeline.sharedNotChecked || nativeReplayRunning) return;
  const id = item.id;
  const key = JSON.stringify(receipt);
  const status = elements["pipeline-native-replay-status"];
  const button = elements["pipeline-native-replay-button"];
  nativeReplayRunning = true;
  button.disabled = true;
  status.textContent = "Replaying the saved receipt in this browser…";
  let text;
  try {
    const result = await window.MathCasePyodide.replayReceipt(receipt);
    text = result?.data?.verdict === "RECEIPT_VERIFIED" && !result.refused
      ? "Receipt verified by replay, including its recorded verdict. A false claim can have a valid receipt. This checks the recorded calculation, not edits to the question or a Lean proof."
      : `Receipt not verified: ${result?.why || result?.data?.why || "the checker did not confirm current verification"} (${result?.code || result?.data?.verdict || "REPLAY_NOT_VERIFIED"}). Your saved answer was kept.`;
  } catch {
    text = "Receipt replay did not finish. No verification was recorded. Your saved answer was kept; try again when the browser engine is available.";
  } finally {
    nativeReplayRunning = false;
    button.disabled = false;
  }
  receiptReplaysThisVisit.set(key, text);
  // Receipt replay never marks the prose question as freshly checked.
  if (active()?.id === id && JSON.stringify(active()?.pipeline?.nativeReceipt) === key) status.textContent = text;
}

function sourceExplanation(state) {
  const explanation = state?.explanation;
  return ["mathcase-worked-explanation-v1", "mathcase-parent-fraction-explanation-v1"].includes(explanation?.schema)
    && (explanation.status === "CHECKED_EVIDENCE_AVAILABLE" || ["CHOOSE_METHOD", "ASK_CHILD", "METHOD_REVIEW", "REVEAL"].includes(explanation.stage))
    && typeof explanation.receipt_sha256 === "string" && /^[0-9a-f]{64}$/u.test(explanation.receipt_sha256)
    && explanation.receipt_sha256 === state?.nativeReceipt?.receipt_sha256
    && Array.isArray(explanation.steps) && explanation.steps.every(step => typeof step === "string")
    ? explanation : null;
}

function sourceLesson(state) {
  const checked = sourceExplanation(state);
  if (checked) return { steps: checked.steps, reason: checked.steps[0] || "" };
  // An attributed explanation without a receipt remains an explanation only.
  // Its text and steps come from the source, never a second browser calculation.
  const formalization = state?.formalization;
  if (state?.sharedNotChecked || state?.status === "ENGINE_UNAVAILABLE" || state?.nativeReceipt || state?.receipt
      || !state?.plainAnswer || typeof formalization?.model_note !== "string" || !formalization.model_note
      || typeof formalization.teaching !== "string" || !Array.isArray(formalization.breakdown)
      || !formalization.breakdown.every(step => typeof step === "string")) return { steps: [], reason: "" };
  return { steps: formalization.breakdown, reason: formalization.teaching === state.plainAnswer ? "" : formalization.teaching };
}

function sourceInterpretationRows(state) {
  if (state?.sharedNotChecked || state?.status === "ENGINE_UNAVAILABLE") return [];
  const form = state?.formalization;
  if (!form || typeof form !== "object") return [];
  return [["Meaning", form.proposed_meaning], ["Values covered", form.domain],
    ["Assumptions", Array.isArray(form.assumptions) && form.assumptions.every(value => typeof value === "string")
      ? form.assumptions.filter(value => value.trim()).join("\n") : ""],
    ["Exact question", form.exact_target]]
    .filter(([,value]) => typeof value === "string" && value.trim());
}

function sourceInterpretationNote(state) {
  return state?.nativeReceipt
    ? "Compare these inputs and assumptions with your question. The receipt covers this calculation; it does not verify that the interpretation matches what you meant."
    : "Compare this proposed interpretation with your question. It has not produced a checked answer.";
}

function renderSourceInterpretation(state) {
  const panel = elements["pipeline-interpretation"];
  if (!panel) return;
  const rows = sourceInterpretationRows(state);
  panel.hidden = !rows.length;
  panel.open = false;
  elements["pipeline-interpretation-title"].textContent = state?.nativeReceipt
    ? "Inputs and assumptions for this check" : "What MathCase understood";
  elements["pipeline-interpretation-note"].textContent = sourceInterpretationNote(state);
  elements["pipeline-interpretation-rows"].replaceChildren(...rows.flatMap(([label,value]) => {
    const term = document.createElement("dt"), description = document.createElement("dd");
    term.textContent = label; description.textContent = value;
    return [term,description];
  }));
}

function renderSourceExplanation(state) {
  const panel = elements["pipeline-explanation-controls"];
  if (!panel) return;
  const explanation = sourceExplanation(state);
  panel.hidden = !explanation || !state.checkpoint || !state.pipelineId;
  if (elements["pipeline-explain"]) {
    elements["pipeline-explain"].disabled = panel.hidden;
    elements["pipeline-explain"].title = panel.hidden ? "No source-defined follow-up is available for this saved answer. Check a supported question first." : "Explain this same checked calculation.";
  }
  if (panel.hidden) return;
  const parent = explanation.schema === "mathcase-parent-fraction-explanation-v1";
  const worksheet = parent || explanation.follow_up_options?.some(option => option?.id === "fraction_why_common_denominator");
  if (elements["pipeline-parent-method"]) {
    elements["pipeline-parent-method"].hidden = !parent;
    elements["pipeline-parent-start"].hidden = !worksheet;
    elements["pipeline-parent-start"].textContent = parent ? "Choose another worksheet method" : "Help me explain it using the worksheet method";
    elements["pipeline-parent-message"].textContent = parent ? [explanation.curriculum_note, explanation.method_connection, explanation.answer].filter(Boolean).join(" ") : "";
    elements["pipeline-parent-reveal"].hidden = explanation.stage !== "ASK_CHILD";
    elements["pipeline-parent-description"].hidden = !["CHOOSE_METHOD", "METHOD_REVIEW"].includes(explanation.stage);
    elements["pipeline-parent-other"].hidden = elements["pipeline-parent-description"].hidden;
    elements["pipeline-parent-options"].replaceChildren(...(explanation.method_options || []).filter(option => option.value === "fraction_strips").map(option => {
      const button = document.createElement("button"); button.type = "button"; button.className = "secondary"; button.textContent = option.label;
      button.addEventListener("click", () => void requestWorkedExplanation("", {mode: "parent_fraction", stage: "choose_method", worksheet_method: option.value})); return button;
    }));
  }
  const labels = { high_school: "School basics", associate: "College introduction", bachelor: "Undergraduate", master: "Advanced", doctorate: "Research level" };
  const levels = Array.isArray(explanation.supported_levels) ? explanation.supported_levels : parent ? Object.keys(labels) : [];
  elements["pipeline-explanation-level"].replaceChildren(...levels.filter(level => typeof level === "string").map(level => {
    const option = document.createElement("option");
    option.value = level; option.textContent = labels[level] || level;
    return option;
  }));
  elements["pipeline-explanation-level"].value = explanation.level;
  const pending = typeof explanationRunning !== "undefined" && explanationRunning;
  elements["pipeline-explanation-button"].disabled = pending;
  elements["pipeline-explanation-level"].disabled = pending;
  const answer = elements["pipeline-follow-up-answer"];
  answer.hidden = !explanation.answer;
  answer.textContent = explanation.answer || "";
  const options = Array.isArray(explanation.follow_up_options) ? explanation.follow_up_options : [];
  elements["pipeline-follow-ups"].replaceChildren(...options.filter(option => typeof option?.id === "string" && typeof option.question === "string").map(option => {
    const button = document.createElement("button");
    button.type = "button"; button.className = "secondary"; button.textContent = option.question;
    button.disabled = pending;
    button.addEventListener("click", () => void requestWorkedExplanation(option.id));
    return button;
  }));
  const limits = Array.isArray(explanation.limits) ? explanation.limits : [];
  elements["pipeline-explanation-limits"].replaceChildren(...limits.filter(limit => typeof limit === "string").map(limit => {
    const li = document.createElement("li"); li.textContent = limit; return li;
  }));
  elements["pipeline-explanation-status"].textContent = pending ? "Getting the source's explanation for this same question…" : "These steps explain the recorded calculation. The same claim and receipt are kept; no Lean proof is run.";
}

async function requestWorkedExplanation(followUpId = "", parentNote = null) {
  const item = active();
  const current = item?.pipeline;
  if (!sourceExplanation(current) || !current.checkpoint || !current.pipelineId || pipelineRunning || explanationRunning) return;
  const status = elements["pipeline-explanation-status"];
  if (item.statement.trim() !== current.claim?.trim() || elements["pipeline-claim"].value.trim() !== current.claim?.trim()) {
    status.textContent = "The question changed. Check the edited question before asking about its answer.";
    return;
  }
  const id = item.id;
  const binding = JSON.stringify(current);
  const level = elements["pipeline-explanation-level"].value || "high_school";
  if (!parentNote && current.explanation?.schema === "mathcase-parent-fraction-explanation-v1") {
    parentNote = {mode: "parent_fraction", stage: current.explanation.stage === "REVEAL" ? "reveal" : "choose_method",
      worksheet_method: current.explanation.worksheet_method || "", follow_up_id: followUpId};
    if (current.explanation.worksheet_method === "other") parentNote.worksheet_method_text = current.explanation.worksheet_method_text || "";
  }
  explanationRunning = true;
  pipelineRunning = true;
  elements["pipeline-run"].disabled = true;
  renderSourceExplanation(current);
  let next, failure;
  try { next = parentNote ? await window.MathCasePipeline.continueQuestion(current, "request_explanation", {...parentNote, level}) : await window.MathCasePipeline.explain(current, level, followUpId); }
  catch (error) { failure = error?.message || "The explanation did not finish. Your saved answer was kept."; }
  finally {
    explanationRunning = false;
    pipelineRunning = false;
    elements["pipeline-run"].disabled = false;
  }
  if (active()?.id !== id) {
    renderSourceExplanation(active()?.pipeline);
    return;
  }
  if (JSON.stringify(active().pipeline) !== binding || active().statement.trim() !== current.claim?.trim()
      || elements["pipeline-claim"].value.trim() !== current.claim?.trim()) {
    renderSourceExplanation(active().pipeline);
    status.textContent = "The question changed while explaining. Your edits were kept; check the edited question when ready.";
    return;
  }
  const sameCheck = next?.claim === current.claim && next?.pipelineId === current.pipelineId
    && JSON.stringify(next.nativeReceipt) === JSON.stringify(current.nativeReceipt)
    && JSON.stringify(next.formalization?.assumptions) === JSON.stringify(current.formalization?.assumptions)
    && next.plainAnswer === current.plainAnswer && next.deterministicVerdict === current.deterministicVerdict
    && next.formalTarget === current.formalTarget && sourceExplanation(next);
  if (!sameCheck) {
    renderSourceExplanation(current);
    status.textContent = failure || "The source did not return the same checked question. Your saved answer was kept.";
    return;
  }
  next.ranInThisBrowser = current.ranInThisBrowser;
  updateCase(id, { pipeline: next, savedAt: new Date().toISOString() });
  renderPipeline(next);
  renderEarlierNotice(active());
}

function draftNeedsCheck(item) {
  return typeof item?.draftQuestion === "string" && (!item.pipeline || item.pipeline.sharedNotChecked || item.draftQuestion.trim() !== (item.checkedDraftQuestion || item.pipeline.originalQuestion || item.pipeline.claim || "").trim());
}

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
  saved: ["Saved question, not checked yet", "This question was saved without a result from this browser. Nothing has been checked yet.", "saved_question_withheld"],
  unsupported: ["Unsupported answer link, not checked", "This board cannot verify answer-receipt links. No question, answer or fingerprint from this link was accepted. Open the original evidence or ask the question again.", "unsupported_answer_link"],
  unreadable: ["Shared link could not be read, not checked", "This shared link is malformed, changed or too large. Nothing from it was checked.", "unreadable_shared_link"]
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
    theoremName, source, filename, receipt: null, saveMode: browserKeepEnabled ? "browser" : "tab", draftQuestion:statement, savedAt: new Date().toISOString()
  };
}

function save(item) {
  cases.set(item.id, item);
  if (item.saveMode === "tab") {
    unsaved.delete(item.id);
    showSaveState();
    return;
  }
  const previousSaveTime = item.savedAt;
  try {
    item.savedAt = new Date().toISOString();
    const serialized = JSON.stringify(item);
    localStorage.setItem(prefix + item.id, serialized);
    if (localStorage.getItem(prefix + item.id) !== serialized) throw new Error("Save readback did not match");
    localStorage.setItem(lastKeptKey,item.id);
    unsaved.delete(item.id);
  } catch {
    item.savedAt = previousSaveTime;
    // Preserve the working copy in memory if browser storage is full or disabled.
    unsaved.add(item.id);
  }
  showSaveState();
}

function showSaveState() {
  const failed = unsaved.has(activeId);
  const temporary = active()?.saveMode === "tab";
  const message = failed ? "Browser save failed. Save a claim file to keep your work."
    : temporary ? "Temporary: only in this tab. Choose Keep on this phone or save a backup before closing."
      : "Saved on this device at " + new Date(active()?.savedAt || Date.now()).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"}) + (active()?.draftFromPhoto ? ". Your photo is not saved." : ".");
  elements["save-state"].textContent = message;
  if (elements["draft-save-note"]) elements["draft-save-note"].textContent = message;
  if (elements["keep-case"]) elements["keep-case"].hidden = !temporary;
  if (elements["discard-tab-case"]) elements["discard-tab-case"].hidden = !temporary;
  if (elements["temporary-mode"]) elements["temporary-mode"].hidden = !browserKeepEnabled;
  elements["save-state"].classList.toggle("error", failed);
  updateContinueControl();
}

function active() { return cases.get(activeId); }

function captureCurrentDraft() {
  const item = active();
  if (!item || !elements["pipeline-claim"]) return;
  const value = elements["pipeline-claim"].value;
  if (item.draftQuestion === value) return;
  item.draftQuestion = value;
  item.savedAt = new Date().toISOString();
  save(item);
}

function updateContinueControl() {
  if (!elements["continue-work"]) return;
  let kept = null;
  try { const id = localStorage.getItem(lastKeptKey); kept = readCase(localStorage.getItem(prefix + id)); } catch { /* Temporary entry remains available. */ }
  elements["continue-work"].hidden = !kept;
}

function continueKeptWork() {
  try {
    const id = localStorage.getItem(lastKeptKey), item = readCase(localStorage.getItem(prefix + id));
    if (!item || item.id !== id) return;
    cases.set(id,item); openCase(id);
    elements["pipeline-entry"].open = true;
    elements["pipeline-claim"].focus();
  } catch { elements["pipeline-status"].textContent = "Saved work is unavailable here. Your current draft was kept; open a backup if you have one."; }
}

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
  clearQuestionPhoto(id);
  cases.delete(id);
  unsaved.delete(id);
  try { localStorage.removeItem(prefix + id); } catch { /* The list still updates. */ }
  settleAfterRemoval(id === activeId);
}

function clearBoard() {
  for (const id of [...cases.keys()]) {
    clearQuestionPhoto(id);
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
// (number_theory.py: "exact computation", "proved theorem", the two "proof reported by
// others" values, "stated assumption"; older receipts say "certified Riemann proof"). Answers from the simpler checkers carry no such field.
const restsOnStates = {
  "exact computation": "checked",
  "proved theorem": "cited",
  "Riemann hypothesis, proof reported by others": "cited",
  "generalized Riemann hypothesis, proof reported by others": "cited",
  "certified Riemann proof": "cited",
  "stated assumption": "assumed"
};

function restsOn(run) {
  return run?.nativeReceipt?.evidence?.rests_on ?? run?.formalization?.native_receipt?.evidence?.rests_on ?? null;
}

// The line under an answer with a receipt. It says no more than MathCase checked: a verdict
// that rests on a cited result or an assumption says so, and so does a value not listed above.
const restsOnCaveats = {
  checked: "",
  cited: ", resting on a cited result named in the answer. MathCase did not check that result itself",
  assumed: ", resting on the assumption stated in the answer",
  unknown: ", resting on something this board does not recognise. MathCase did not check that"
};

function restsOnBasis(run) {
  const rests = restsOn(run);
  if (rests === null) return "checked";
  return Object.hasOwn(restsOnStates, rests) ? restsOnStates[rests] : "unknown";
}

function checkedLine(run) {
  return `Checked: ${window.MathCasePipeline.checkerLabel(run.checkedBy)}${restsOnCaveats[restsOnBasis(run)]}. Not checked: a Lean kernel proof for this statement yet.`;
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
  if (draftNeedsCheck(item)) return {key:"unchecked",text:item.pipeline ? "edited; not checked" : "draft; not checked"};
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
  captureCurrentDraft();
  const linkedFraction = location.hash === "#fraction-receipt" || location.hash.startsWith("#fraction-receipt=");
  const linkedPipeline = location.hash === "#pipeline" || location.hash.startsWith("#pipeline=");
  const linkedUnsupported = location.hash === "#answer-receipt" || location.hash.startsWith("#answer-receipt=");
  const destination = cases.get(id);
  if (!preserveShareLink && activeId && (
    (linkedFraction && (!destination?.fractionReceipt || id !== activeId)) ||
    (linkedPipeline && (!isImportedPipeline(destination?.pipeline) || id !== activeId)) ||
    (linkedUnsupported && id !== activeId)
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
  if (item.saveMode !== "tab") { try { localStorage.setItem(lastKeptKey,id); } catch { /* Save status handles unavailable storage. */ } }
  showSaveState();
  renderCases();
  updateActions();
  compareReceipt();
  compareTarget();
  compareFractionReceipt();
  fractionStatus();
  renderPipeline(item.pipeline || null);
  renderEarlierNotice(item);
  renderGuidedHistory(item);
  report();
}

// An answer saved by an earlier version of the board is shown for what it is, not as a live answer.
function renderEarlierNotice(item) {
  const earlier = savedByEarlierVersion(item, currentEngineRevision());
  const label = elements["pipeline-answer-label"];
  const note = elements["pipeline-earlier-note"];
  const hasResult = item.pipeline?.confirmedTarget ? Boolean(item.pipeline.nativeReceipt) : Boolean(item.pipeline?.nativeReceipt || item.pipeline?.receipt);
  const fresh = checksThisVisit.has(pipelineRunKey(item.id, item.pipeline));
  if (label) label.textContent = item.pipeline?.confirmedTarget
    ? (!hasResult ? "Proposed calculation, not checked" : hasResult && !fresh ? "Saved confirmed calculation" : "Confirmed calculation")
    : earlier ? "Earlier answer, not rechecked" : hasResult && !fresh ? "Saved answer" : "Answer";
  if (note) {
    note.hidden = !earlier;
    note.textContent = earlier ? `${earlierVersionNote(item)}. Ask the question again to check it with this board.` : "";
  }
  const viewNote = elements["pipeline-view-note"];
  if (viewNote) {
    viewNote.hidden = !hasResult;
    viewNote.textContent = !hasResult ? "" : fresh
      ? (item.pipeline?.confirmedTarget ? "Only your confirmed calculation was checked during this visit." : "This question was checked in this browser during this visit.")
      : "This is a saved result. Opening this card did not run a check.";
  }
}

function renderPipeline(state) {
  renderCompactBoard(state);
  if (!elements["pipeline-result"]) return;
  const questions = state && Array.isArray(state.questions)
    ? state.questions.filter((question) => !/^Run (the|the generated) /u.test(question) && !(state.explanation?.follow_up_options || []).some(option => option.question?.trim() === question.trim()))
    : [];
  // A read-only browser-test hook. It exposes the already-rendered Python
  // projection, never credentials or provider data, so the typed board test
  // can compare status and receipt fingerprints with the source scoreboard.
  window.__MATHCASE_LAST_PIPELINE = state;
  renderQuestionPhoto();
  if (elements["pipeline-copy-answer-status"]) elements["pipeline-copy-answer-status"].textContent = "";
  if (elements["pipeline-copy-answer-text"]) {
    elements["pipeline-copy-answer-text"].value = "";
    elements["pipeline-copy-answer-text"].hidden = true;
    elements["pipeline-copy-answer-label"].hidden = true;
  }
  elements["pipeline-result"].hidden = !state;
  if (!state) {
    elements["pipeline-status"].textContent = "";
    elements["pipeline-claim"].value = active()?.draftQuestion ?? active()?.guidedQuestion ?? "";
    if (elements["pipeline-explanation-controls"]) elements["pipeline-explanation-controls"].hidden = true;
    return;
  }
  elements["pipeline-claim"].value = active()?.draftQuestion ?? state.originalQuestion ?? state.claim ?? "";
  elements["pipeline-result"].hidden = draftNeedsCheck(active()) || photoDraftNeedsReview(elements["pipeline-claim"].value);
  if (elements["pipeline-target-scope"]) {
    elements["pipeline-target-scope"].hidden = !state.confirmedTarget;
    elements["pipeline-target-scope"].textContent = !state.confirmedTarget ? "" : state.nativeReceipt
      ? "Checked only the calculation you confirmed: " + state.confirmedTarget + ". Your original wording was not independently verified."
      : "No receipt was produced for the calculation you proposed: " + state.confirmedTarget + ". Your editable question was kept.";
  }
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
      ? checkedLine(state)
      : state.status === "ENGINE_UNAVAILABLE"
        ? "Nothing was checked because the browser engine is unavailable."
        : unmatchedQuestion
          ? "I couldn't tell what kind of math question this is, so nothing was checked."
          : (typeof state.formalization?.model_note === "string" && state.formalization.model_note
            || state.teaching || "MathCase recognised this kind of question, but it cannot check it yet.");
    const photoScope = hasReceipt && active()?.draftFromPhoto
      ? "This checks the confirmed text, not the photo or the accuracy of its transcription." : "";
    elements["pipeline-answer-note"].textContent = [answerNote === answerHeadline ? "" : answerNote,photoScope].filter(Boolean).join(" ");
  }
  if (elements["pipeline-clarify-question"]) elements["pipeline-clarify-question"].hidden = !unmatchedQuestion && !state.formalization?.guided_form;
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
    elements["pipeline-answer-details"].hidden = !(answer.rows || []).length && !state.nativeReceipt;
    elements["pipeline-answer-details"].open = false;
  }
  renderNativeReplay(state);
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
        const did = restsOnBasis(state) === "checked" ? "checked this claim" : "ran this calculation";
        return ` Browser Python ${state.browserEngine.pyodide_version || "engine"} ${did} in ${state.browserEngine.check_ms} ms after load.`;
      }
      if (status === "LOADING") return " Browser Python is loading; the first check takes a few seconds.";
      if (status === "FAILED" || status === "NOT_LOADED") return " Browser Python is unavailable; nothing was checked.";
      if (hasReceipt) return " Browser Python loaded. The recorded result is shown below.";
      return ` Browser Python ${state.browserEngine.pyodide_version || "engine"} loaded; no receipt was produced.`;
    })() : "";
    elements["pipeline-case-meta"].textContent = ["unsupported", "unreadable"].includes(state.notCheckedOrigin)
      ? "No answer from this link was imported. Your saved questions remain available in My questions."
      : !hasReceipt && !state.formalTarget
      ? "Saved to this board."
      : state.formalTarget
      ? `Saved to this board · ${category}. The exact Lean statement below is a candidate until a checker accepts it.${engine}`
      : `Saved to this board · ${category}.${engine}`;
  }
  elements["pipeline-answer-actions"].hidden = !state.formalTarget;
  // A question that was not run by this browser can be run from the card itself.
  if (elements["pipeline-recheck"]) {
    const action = rerunAction(state);
    elements["pipeline-recheck"].hidden = !action;
    if (elements["pipeline-recheck-button"]) elements["pipeline-recheck-button"].textContent = action;
    if (action && elements["pipeline-recheck-status"]) {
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
  const explanation = sourceExplanation(state);
  const breakdown = explanation?.schema === "mathcase-parent-fraction-explanation-v1" ? explanation.steps : explanation?.steps.length ? explanation.steps : Array.isArray(state.breakdown) && state.breakdown.length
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
  renderSourceExplanation(state);
  renderSourceInterpretation(state);
  renderCompactBoard(state);
  const ai = state.aiGuidance && typeof state.aiGuidance === "object" ? state.aiGuidance : null;
  elements["pipeline-ai-guidance"].textContent = "Your words are kept as you wrote them. An answer is only called checked when it has a receipt.";
  const events = Array.isArray(state.events) ? state.events : [];
  elements["pipeline-events"].textContent = events.length
    ? events.map((event, index) => `${index + 1}. ${event.type}${event.note ? ": " + event.note : ""}`).join("\n")
    : "No continuation events yet.";
  elements["pipeline-status"].textContent = draftNeedsCheck(active()) || photoDraftNeedsReview(elements["pipeline-claim"].value)
    ? "Review your latest draft, then check it. Earlier records remain separate."
    : state.sharedNotChecked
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


function renderCompactBoard(state) {
  if (!elements.board) return;
  const pendingPhoto = photoDraftNeedsReview(active()?.draftQuestion ?? elements["pipeline-claim"]?.value ?? "");
  const edited = draftNeedsCheck(active()) || pendingPhoto;
  elements.board.classList.toggle("has-result", Boolean(state) && !edited);
  if (elements["draft-check-note"]) {
    elements["draft-check-note"].textContent = pendingPhoto
      ? "Photo changed. Review and confirm the text before checking; earlier results belong to their earlier versions."
      : edited && state && !state.sharedNotChecked
      ? "Edited since last check. Last checked: " + (state.originalQuestion || state.claim) + ". Your latest draft has not been checked."
      : edited ? "Draft not checked. Review it, then choose Check my question." : "";
  }
  if (elements["pipeline-run"]) elements["pipeline-run"].textContent = edited && state ? "Check my changes" : "Check my question";
  const status = elements["pipeline-status"];
  if (status && elements["pipeline-answer-headline"]?.parentElement) {
    if (state && !edited) elements["pipeline-answer-headline"].parentElement.appendChild(status);
    else elements["pipeline-entry"].appendChild(status);
  }
  const original = active()?.draftQuestion ?? state?.originalQuestion ?? state?.claim ?? "";
  if (elements["pipeline-heading"]) elements["pipeline-heading"].textContent = state ? original : "Put the problem in your words";
  if (elements["pipeline-entry"]) {
    // Keep the next question directly editable after every result.
    elements["pipeline-entry"].open = true;
  }
  const rerun = elements["pipeline-recheck"], details = elements["pipeline-answer-details"];
  if (rerun && details?.appendChild) {
    if (state?.nativeReceipt || state?.receipt) details.appendChild(rerun);
    else details.parentElement.insertBefore(rerun, details);
  }
  if (elements["pipeline-first-reason"]) {
    const lesson = sourceLesson(state), steps = lesson.steps;
    elements["pipeline-first-reason"].textContent = lesson.reason;
    elements["pipeline-first-reason"].hidden = !lesson.reason;
    const list = elements["pipeline-breakdown"], panel = elements["pipeline-worked-steps"], details = elements["pipeline-answer-details"];
    if (list && panel && details) {
      if (steps.length) panel.insertBefore(list, elements["pipeline-explanation-controls"]);
      else details.appendChild(list);
    }
    // Offer "See steps" only when there is checked working to show.
    if (elements["pipeline-show-steps"]) elements["pipeline-show-steps"].hidden = !steps.length;
    if (elements["pipeline-missing-working"]) {
      elements["pipeline-missing-working"].hidden = Boolean(steps.length) || !state;
      elements["pipeline-missing-working"].textContent = state?.nativeReceipt
        ? "This engine record does not provide a separate mathematical derivation here. Checking details show the recorded inputs and run."
        : "No answer was checked, so there is no checked mathematical working to show. Edit or clarify the question to continue.";
    }
  }
  const displayed = state?.originalQuestion || state?.claim || "";
  if (elements["guided-original"]?.textContent && elements["guided-original"].textContent !== displayed) {
    elements["guided-review"].hidden = true;
    elements["pipeline-guided"].open = false;
  }
}

// Images and their recognition drafts exist only in this tab, outside case exports.
const questionPhotos = new Map();
function renderQuestionPhoto() {
  const panel = elements["question-photo"];
  if (!panel) return;
  const photo = questionPhotos.get(activeId);
  panel.hidden = !photo;
  if (elements["draft-photo-note"]) {
    elements["draft-photo-note"].hidden = !active()?.draftFromPhoto || Boolean(photo);
    elements["draft-photo-note"].textContent = "The photo was not kept. Your text is here; review it or reattach your original photo.";
  }
  elements["pipeline-entry"].classList.toggle("photo-attached", Boolean(photo));
  if (!photo) { elements["question-photo-preview"].removeAttribute("src"); return; }
  elements["question-photo-preview"].src = photo.url;
  elements["question-photo-confirm"].checked = photo.confirmedText === elements["pipeline-claim"].value.trim() && Boolean(photo.confirmedText);
  elements["question-photo-status"].textContent = photo.status;
  elements["question-photo-read"].disabled = typeof globalThis.TextDetector !== "function" || photo.reading;
}

function clearQuestionPhoto(id) {
  const photo = questionPhotos.get(id);
  questionPhotos.delete(id);
  if (photo && ![...questionPhotos.values()].some(other => other.url === photo.url)) URL.revokeObjectURL(photo.url);
  if (id === activeId) renderQuestionPhoto();
}

function copyQuestionPhoto(from, to) {
  const photo = questionPhotos.get(from);
  if (photo && from !== to) questionPhotos.set(to,{...photo,reading:false});
}

function photoDraftNeedsReview(question, id = active()?.id) {
  const photo = questionPhotos.get(id);
  return Boolean(photo && (photo.reading || !photo.confirmedText || photo.confirmedText !== question.trim()));
}

function photoConfirmed(question) {
  if (!photoDraftNeedsReview(question,activeId)) return true;
  elements["pipeline-entry"].open = true;
  elements["pipeline-status"].textContent = "Compare the question with the photo, correct any marks, then confirm it before checking.";
  elements["question-photo-confirm"].focus();
  return false;
}

async function attachQuestionPhoto(input) {
  const startingCase = activeId;
  const file = input.files?.[0];
  if (!file) { elements["pipeline-status"].textContent = "No photo selected. Your text is still here; you can type or paste it."; return; }
  input.value = "";
  if (file.size > 8 * 1024 * 1024) { elements["pipeline-status"].textContent = "Choose a photo under 8 MB, or type the question. Your text was kept."; return; }
  const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (activeId !== startingCase) return;
  const ascii = (start, length) => String.fromCharCode(...bytes.slice(start, start + length));
  const raster = bytes[0] === 0xff && bytes[1] === 0xd8 || ascii(0,8) === "\x89PNG\r\n\x1a\n"
    || ["GIF87a","GIF89a"].includes(ascii(0,6)) || ascii(0,4) === "RIFF" && ascii(8,4) === "WEBP";
  if (!raster) { elements["pipeline-status"].textContent = "Choose a JPEG, PNG, WebP or GIF photo, or type the question. Your text was kept."; return; }
  const question = elements["pipeline-claim"].value;
  if (active()?.saveMode !== "tab") {
    const item = newCase("",question); addCase(item,elements["pipeline-claim"]);
    elements["pipeline-claim"].value = question;
  }
  clearQuestionPhoto(activeId);
  const photo = {file,url:URL.createObjectURL(file),confirmedText:"",reading:false,generation:0,
    status: typeof globalThis.TextDetector === "function"
      ? "Photo attached locally. It has not been read or checked. You can request on-device text reading."
      : "Photo attached locally. Image reading is unavailable here. Type or paste the text; no image was uploaded."};
  questionPhotos.set(activeId,photo);
  active().draftFromPhoto = true;
  captureCurrentDraft();
  save(active());
  elements["pipeline-entry"].open = true;
  elements["pipeline-result"].hidden = true;
  renderQuestionPhoto(); renderCompactBoard(active()?.pipeline || null);
  elements["pipeline-status"].textContent = photo.status;
  elements["pipeline-claim"].focus();
}

async function readQuestionPhoto() {
  const id = activeId, photo = questionPhotos.get(id);
  if (!photo || photo.reading || typeof globalThis.TextDetector !== "function") return;
  const generation = photo.generation;
  photo.reading = true; photo.status = "Reading locally. No mathematics has been checked."; renderQuestionPhoto();
  let bitmap;
  try {
    bitmap = await createImageBitmap(photo.file);
    if (bitmap.width * bitmap.height > 20000000) throw new Error("image too large");
    const blocks = await new globalThis.TextDetector().detect(bitmap);
    if (questionPhotos.get(id) !== photo || activeId !== id) return;
    if (photo.generation !== generation) { photo.status = "Your text changed. The image-reading reply was ignored; your edits were kept."; return; }
    const text = blocks.map(block => typeof block.rawValue === "string" ? block.rawValue : "").filter(Boolean).join("\n");
    if (!text.trim() || text.length > 4000) throw new Error("no bounded transcription");
    elements["pipeline-claim"].value = text;
    elements["pipeline-claim"].dispatchEvent(new Event("input",{bubbles:true}));
    photo.status = "Machine-read text is unconfirmed. Compare every mark and correct it before confirming. No mathematics has been checked.";
  } catch {
    photo.status = "Image reading did not produce usable text. Your draft was kept. Type or paste what you see; nothing was checked.";
  } finally {
    bitmap?.close(); photo.reading = false;
    if (questionPhotos.get(id) === photo && activeId === id) renderQuestionPhoto();
  }
}

elements["question-camera"]?.addEventListener("click", () => elements["question-camera-file"].click());
elements["question-library"]?.addEventListener("click", () => elements["question-library-file"].click());
for (const name of ["question-camera-file","question-library-file"]) {
  elements[name]?.addEventListener("change", () => void attachQuestionPhoto(elements[name]));
  elements[name]?.addEventListener("cancel", () => { elements["pipeline-status"].textContent = "Photo selection cancelled. Your text was kept; you can type or paste it."; });
}
elements["question-photo-read"]?.addEventListener("click", () => void readQuestionPhoto());
elements["question-photo-remove"]?.addEventListener("click", () => clearQuestionPhoto(activeId));
elements["question-photo-confirm"]?.addEventListener("change", () => {
  const photo = questionPhotos.get(activeId);
  if (photo) {
    photo.generation++;
    photo.confirmedText = elements["question-photo-confirm"].checked ? elements["pipeline-claim"].value.trim() : "";
  }
});
window.addEventListener?.("pagehide", captureCurrentDraft);
document.addEventListener?.("visibilitychange", () => { if (document.visibilityState === "hidden") captureCurrentDraft(); });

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

async function startLocalPipeline(confirmed) {
  if (pipelineRunning) return;
  const question = elements["pipeline-claim"].value.trim();
  if (!photoConfirmed(question)) return;
  const startingPhoto = questionPhotos.get(activeId), photoGeneration = startingPhoto?.generation;
  const photoOrigin = Boolean(startingPhoto || active()?.draftFromPhoto);
  const guided = Boolean(confirmed?.confirmedTarget && confirmed.caseId === activeId);
  const claim = guided ? confirmed.confirmedTarget : question;
  const guidedToken = guided ? (confirmed.generation ?? guidedGeneration) : null;
  if (guided && confirmed.question !== question) return;
  if (!claim) {
    elements["pipeline-status"].textContent = "Write the problem first, in your own words.";
    elements["pipeline-claim"].focus();
    return;
  }
  const button = elements["pipeline-run"];
  const submittedFromEntry = document.activeElement === button || document.activeElement === elements["pipeline-claim"] || document.activeElement === elements["guided-check"];
  elements.board?.classList?.remove?.("question-expanded");
  pipelineRunning = true;
  button.disabled = true;
  elements["pipeline-status"].textContent = "Reading the claim locally…";
  const startingCase = activeId;
  try {
    const state = await window.MathCasePipeline.start(claim);
    if (state && typeof state === "object") state.ranInThisBrowser = true;
    if (activeId !== startingCase || elements["pipeline-claim"].value.trim() !== question
        || (guided && (elements["guided-target"].value.trim() !== claim || guidedToken !== guidedGeneration))) {
      if (guided) elements["guided-status"].textContent = "The question or suggestion changed. That reply was ignored; your edits were kept.";
      return;
    }
    if (questionPhotos.get(startingCase) !== startingPhoto || startingPhoto?.generation !== photoGeneration) {
      elements["pipeline-status"].textContent = "The photo or transcription changed. That reply was not attached; review the current text and check again.";
      return;
    }
    if (guided && state.status === "ENGINE_UNAVAILABLE") {
      elements["guided-status"].textContent = "The engine is unavailable. This calculation was not checked; your editable question and previous saved result were kept.";
      return;
    }
    // Keep each problem in its own claim so an example or earlier work is never overwritten.
    let destination = active();
    const reusable = guided || destination && !destination.pipeline && !isImportedPipeline(destination.pipeline)
      && !destination.statement.trim() && !destination.source.trim();
    if (!reusable) {
      destination = newCase();
      save(destination);
      activeId = destination.id;
    }
    if (guided) { state.originalQuestion = question; state.confirmedTarget = claim; }
    const shortTitle = question.replace(/\s+/gu, " ").split(/(?<=[.?!])\s/u)[0].slice(0, 60);
    const changes = {
      title: destination.titleLocked ? destination.title : shortTitle,
      titleLocked: Boolean(destination.titleLocked),
      statement: question,
      draftQuestion: elements["pipeline-claim"].value,
      checkedDraftQuestion: elements["pipeline-claim"].value,
      draftFromPhoto: photoOrigin,
      pipeline: state,
      savedAt: new Date().toISOString()
    };
    if (guided) {
      const previous = Array.isArray(destination.guidedChecks) ? [...destination.guidedChecks] : [];
      const oldPipeline = destination.pipeline;
      if (oldPipeline && !previous.some(entry => JSON.stringify(entry.pipeline) === JSON.stringify(oldPipeline))) {
        previous.push({question: destination.statement, target: oldPipeline.confirmedTarget || oldPipeline.claim,
          receipt: oldPipeline.nativeReceipt || oldPipeline.receipt || null,
          pipeline: JSON.parse(JSON.stringify(oldPipeline)), origin: "previous_saved_result"});
      }
      changes.guidedChecks = [...previous, {question, target: claim, receipt: state.nativeReceipt || null,
        pipeline: JSON.parse(JSON.stringify(state)), answer: state.answer?.headline || "", status: state.status}];
    }
    if (!guided && state.status === "READY_FOR_LEAN_CHECK") {
      changes.formalTarget = state.formalTarget;
      changes.theoremName = "mathcase_pipeline_claim";
      changes.source = state.leanSource;
    } else if (!guided) {
      changes.formalTarget = "";
      changes.theoremName = "";
      changes.source = "";
    }
    const focusResult = submittedFromEntry && (document.activeElement === button || document.activeElement === elements["pipeline-claim"] || document.activeElement === elements["guided-check"] || document.activeElement === document.body);
    checksThisVisit.add(pipelineRunKey(activeId, state));
    if (startingPhoto) copyQuestionPhoto(startingCase,activeId);
    updateCase(activeId, changes);
    openCase(activeId);
    renderPipeline(state);
    if (guided) elements["guided-status"].textContent = state.nativeReceipt
      ? "Checked only your confirmed calculation. See its verdict above; the original wording was not independently verified."
      : "No receipt was produced for this proposed calculation. Your original question was kept.";
    if (focusResult) {
      elements["pipeline-answer-headline"].focus({ preventScroll: true });
      elements["pipeline-result"].scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  } catch (error) {
    elements["pipeline-status"].textContent = error?.message || "The local pipeline could not start.";
  } finally {
    pipelineRunning = false;
    button.disabled = false;
  }
}

async function appendPipelineEvent(type) {
  if (type === "request_explanation") return requestWorkedExplanation();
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
  if (pipelineRunning) return;
  const starting = cases.get(id);
  if (!starting || !rerunAction(starting.pipeline)) return;
  if (starting.statement.trim() !== claim.trim()) {
    elements["pipeline-status"].textContent = "This saved answer belongs to a different question. Editing the saved statement does not change the question box. Choose Edit question to enter and check the new question, or restore the saved statement before rerunning.";
    return;
  }
  const statement = starting.statement;
  const priorClaim = starting.pipeline.claim;
  if (elements["pipeline-claim"].value.trim() !== claim.trim()) {
    elements["pipeline-status"].textContent = "The question above was edited. Use Check my question to check the edited question; this button reruns the saved one.";
    return;
  }
  const status = elements["pipeline-status"];
  const button = elements["pipeline-recheck-button"];
  const cardStatus = elements["pipeline-recheck-status"];
  const say = (text) => {
    if (status) status.textContent = text;
    if (cardStatus) cardStatus.textContent = text;
  };
  say("Checking the question in this browser…");
  pipelineRunning = true;
  if (button) button.disabled = true;
  if (elements["pipeline-run"]) elements["pipeline-run"].disabled = true;
  let fresh;
  try { fresh = await window.MathCasePipeline.start(claim); } catch { fresh = null; }
  if (button) button.disabled = false;
  pipelineRunning = false;
  if (elements["pipeline-run"]) elements["pipeline-run"].disabled = false;
  if ((hash !== undefined && location.hash !== hash) || activeId !== id) return;
  const item = cases.get(id);
  if (!item || item.statement !== statement || item.pipeline?.claim !== priorClaim || elements["pipeline-claim"].value.trim() !== claim.trim()) {
    say("The question changed while checking. Your edits were kept; check the edited question when ready.");
    return;
  }
  if (!fresh || fresh.status === "ENGINE_UNAVAILABLE") {
    checksThisVisit.delete(pipelineRunKey(id, item.pipeline));
    renderEarlierNotice(item);
    say(item.pipeline.nativeReceipt || item.pipeline.receipt
      ? "The recheck did not run because the browser engine did not load. Your previous saved result was kept."
      : "Not checked yet: the browser engine did not load.");
    return;
  }
  const eventType = notCheckedWording[origin]?.[2] || "question_recomputed";
  const state = {
    ...fresh, rechecked: true, ranInThisBrowser: true, claim,
    claimSha256: fresh.claimSha256 || item.pipeline?.claimSha256 || "",
    events: [{ type: eventType, iteration: 0 }, ...(Array.isArray(fresh.events) ? fresh.events : []),
      ...(item.pipeline?.events || []).slice(1).filter((event) => event.type !== eventType && event.note)]
  };
  const changes = { pipeline: state, savedAt: new Date().toISOString() };
  if (item.pipeline.sharedNotChecked && state.status === "READY_FOR_LEAN_CHECK" && !item.formalTarget && !item.source.trim()) {
    changes.formalTarget = state.formalTarget;
    changes.theoremName = "mathcase_pipeline_claim";
    changes.source = state.leanSource;
  }
  checksThisVisit.add(pipelineRunKey(id, state));
  updateCase(id, changes);
  renderCases();
  renderPipeline(state);
  renderEarlierNotice(active());
}

elements["pipeline-recheck-button"]?.addEventListener("click", () => {
  const item = active();
  const run = item?.pipeline;
  if (!rerunAction(run)) return;
  if (run.confirmedTarget && run.originalQuestion === item.statement) {
    elements["guided-target"].value = run.confirmedTarget;
    void startLocalPipeline({ confirmedTarget: run.confirmedTarget, question: run.originalQuestion, caseId: item.id });
    return;
  }
  void recheckSharedPipeline(item.id, run.claim, undefined, run.sharedNotChecked ? run.notCheckedOrigin || "link" : "rerun");
});
elements["pipeline-native-replay-button"]?.addEventListener("click", () => void replayNativeReceipt());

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

function openUncheckedShare(origin, message) {
  // Keep the error separate from every saved answer. Never parse an unsupported
  // answer projection, and never overwrite a question or proof to display it.
  let item = [...cases.values()].find(candidate => candidate.pipeline?.notCheckedOrigin === origin &&
    candidate.pipeline.sharedNotChecked && !candidate.statement.trim() && !candidate.notes.trim() &&
    !candidate.source.trim() && !candidate.formalTarget.trim());
  if (!item) {
    item = newCase("Shared link, not checked");
    item.pipeline = sharedNotChecked("", "", [], origin);
    save(item);
  }
  openCase(item.id, true);
  fractionStatus(message, true);
  elements["board"].scrollIntoView({ block: "start" });
}

function openLinkedPipeline() {
  if (location.hash === "#answer-receipt" || location.hash.startsWith("#answer-receipt=")) {
    openUncheckedShare("unsupported", "This answer receipt link is unsupported. Nothing from it was checked; your saved questions are unchanged.");
    return true;
  }
  if (location.hash !== "#pipeline" && !location.hash.startsWith("#pipeline=")) return false;
  const shared = decodePipelineShare();
  if (!shared) {
    openUncheckedShare("unreadable", "The shared question link is malformed or too large. Nothing from it was checked.");
    return true;
  }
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
    selection = localStorage.getItem(location.hash === "#continue" ? lastKeptKey : selectionKey);
  } catch { /* Save reports when the browser restricts storage. */ }
  if (openLinkedPipeline()) return;
  // A fraction link must finish its own verification before any saved answer opens.
  if (location.hash === "#fraction-receipt" || location.hash.startsWith("#fraction-receipt=")) return;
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

function startNewQuestion() {
  for (const id of ["pipeline-worked-steps", "pipeline-answer-details", "pipeline-technical-details", "pipeline-continue-details", "pipeline-guided"]) {
    if (elements[id]) elements[id].open = false;
  }
  if (elements["guided-review"]) elements["guided-review"].hidden = true;
  elements.board?.classList?.remove?.("question-expanded");
  addCase(newCase(), elements["pipeline-claim"]);
}
elements["new-case"].addEventListener("click", startNewQuestion);
elements["start-new-case"]?.addEventListener("click", startNewQuestion);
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
  captureCurrentDraft();
  const photo = questionPhotos.get(activeId);
  if (photo) { photo.confirmedText = ""; photo.generation++; elements["question-photo-confirm"].checked = false; }
  if (!elements["pipeline-result"].hidden) {
    elements["pipeline-result"].hidden = true;
    elements["pipeline-status"].textContent = "Question edited. Check it again for an updated answer.";
  }
  renderCompactBoard(active()?.pipeline || null);
  renderCases();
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
elements["pipeline-explanation-button"]?.addEventListener("click", () => void requestWorkedExplanation());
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

// Guided-history envelopes carry saved data, never verification authority.
function guidedHistoryCanonical(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(guidedHistoryCanonical).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort().map(key => {
    if (["__proto__", "constructor", "prototype"].includes(key)) throw new Error("Unsafe saved-history key");
    return JSON.stringify(key) + ":" + guidedHistoryCanonical(value[key]);
  }).join(",") + "}";
  throw new Error("Saved history must contain JSON values only");
}
async function exportGuidedHistory(item) {
  const entries = [...(item.guidedChecks || [])];
  if (item.pipeline && !item.pipeline.sharedNotChecked && !entries.some(entry => JSON.stringify(entry.pipeline) === JSON.stringify(item.pipeline))) {
    entries.push({question: item.statement, target: item.pipeline.confirmedTarget || item.pipeline.claim || "",
      pipeline: item.pipeline, receipt: item.pipeline.nativeReceipt || null, origin: "current_saved_result"});
  }
  for (const receipt of [item.fractionReceipt, item.receipt]) {
    if (receipt && !entries.some(entry => JSON.stringify(entry.pipeline?.nativeReceipt || entry.receipt) === JSON.stringify(receipt))) {
      entries.push({question: item.statement, target: "", pipeline: null, receipt, origin: "saved_attached_receipt"});
    }
  }
  if (entries.length > 64) throw new Error("Complete history exceeds 64 saved steps; nothing was discarded or exported.");
  let previous = null;
  const records = [];
  for (const entry of entries) {
    // Only this case's records are included, never preferences or the unshared copy preview.
    const value = JSON.parse(JSON.stringify({question: entry.question || "", target: entry.target || "",
      pipeline: entry.pipeline || null, receipt: entry.pipeline?.nativeReceipt || entry.receipt || null,
      origin: entry.origin || "saved_step", status: entry.status || entry.pipeline?.status || "NOT_CHECKED",
      answer: entry.answer || "", failure: entry.failure || null}));
    const record = {previous_sha256: previous, entry: value};
    const digest = await window.MathCasePipeline.digest(guidedHistoryCanonical(record));
    records.push({...record, record_sha256: digest}); previous = digest;
  }
  const history = {schema: "mathcase-guided-history-v1", records};
  return {...history, history_sha256: await window.MathCasePipeline.digest(guidedHistoryCanonical(history))};
}
async function importGuidedHistory(history) {
  if (history?.schema !== "mathcase-guided-history-v1" || !Array.isArray(history.records) || history.records.length > 64) throw new Error("Unsupported saved-history envelope");
  const core = {schema: history.schema, records: history.records};
  if (await window.MathCasePipeline.digest(guidedHistoryCanonical(core)) !== history.history_sha256) throw new Error("Saved-history checksum differs");
  let previous = null;
  const entries = [];
  for (const record of history.records) {
    if (record.previous_sha256 !== previous || !record.entry || typeof record.entry !== "object") throw new Error("Saved-history order differs");
    const digest = await window.MathCasePipeline.digest(guidedHistoryCanonical({previous_sha256: previous, entry: record.entry}));
    if (record.record_sha256 !== digest) throw new Error("Saved-history record differs");
    const entry = record.entry;
    if (typeof entry.question !== "string" || entry.question.length > 40000 || typeof entry.target !== "string" || entry.target.length > 40000
        || (entry.pipeline !== null && (typeof entry.pipeline !== "object" || Array.isArray(entry.pipeline)))
        || (entry.receipt !== null && (typeof entry.receipt !== "object" || Array.isArray(entry.receipt)))) throw new Error("Unsupported saved-history entry");
    if (entry.pipeline?.nativeReceipt && guidedHistoryCanonical(entry.pipeline.nativeReceipt) !== guidedHistoryCanonical(entry.receipt)) throw new Error("Saved-history receipt binding differs");
    entries.push({...JSON.parse(JSON.stringify(entry)), imported: true, importedRecordSha256: digest});
    previous = digest;
  }
  // A checksum detects corruption, not truth. Every imported result remains unverified.
  return entries;
}

elements["export-case"].addEventListener("click", async () => {
  captureCurrentDraft();
  elements["case-export-status"].textContent = "Preparing your backup…";
  const item = active();
  const packet = {
    schema_version: "mathcase-visitor-case-v4",
    id: item.id,
    title: item.title,
    statement: item.statement,
    working_notes: item.notes,
    formal_target: item.formalTarget || "",
    theorem_name: item.theoremName || "",
    source: item.source,
    draft_question: item.draftQuestion ?? item.pipeline?.originalQuestion ?? item.pipeline?.claim ?? "",
    checked_draft_question: item.checkedDraftQuestion || "",
    photo_was_attached: Boolean(item.draftFromPhoto),
    filename: filename(item),
    receipt: item.receipt || null,
    ...(item.pipeline ? { pipeline: item.pipeline } : {}),
    ...(item.fractionReceipt ? { fraction_receipt: item.fractionReceipt } : {}),
    exported_at_utc: new Date().toISOString()
  };
  const versionAtStart = JSON.stringify(item);
  try {
    if (item.pipeline || item.fractionReceipt || item.receipt || Array.isArray(item.guidedChecks) && item.guidedChecks.length) {
      packet.guided_history = await exportGuidedHistory(item);
      if (item.pipeline?.sharedNotChecked) packet.pipeline = [...(item.guidedChecks || [])].reverse().find(entry => entry.pipeline)?.pipeline || item.pipeline;
    }
    if (packet.draft_question.length > 40000) throw new Error("This draft exceeds the 40,000-character backup limit. Your text is kept here; copy it before closing.");
    if (active()?.id !== item.id || JSON.stringify(active()) !== versionAtStart || elements["pipeline-claim"].value !== packet.draft_question) {
      throw new Error("Your work changed while the backup was being prepared. No file was downloaded; save again for the latest text.");
    }
    const serialized = JSON.stringify(packet, null, 2) + "\n";
    if (new TextEncoder().encode(serialized).byteLength > maxCaseBytes) throw new Error("The complete formatted backup exceeds 4 MiB. Nothing was downloaded; your draft is kept here.");
    downloadText("mathcase-question.json",serialized,"application/json;charset=utf-8");
    elements["case-export-status"].textContent = "Backup download requested with your latest draft and earlier records. Check your downloads before closing. The readable file contains your work, not your photo; keep an off-device copy to survive phone loss.";
  } catch (error) {
    elements["case-export-status"].textContent = "Backup not created: " + error.message;
  }
});

elements["import-case"].addEventListener("click", () => elements["case-file"].click());
elements["case-file"].addEventListener("change", async () => {
  const file = elements["case-file"].files[0];
  elements["case-file"].value = "";
  if (!file) return;
  if (file.size > maxCaseBytes) { report("Case import is limited to 4 MiB.", true); return; }
  try {
    const packet = JSON.parse(await file.text());
    const draftBackup = packet?.schema_version === "mathcase-visitor-case-v4";
    if (!new Set(["mathcase-visitor-case-v1", "mathcase-visitor-case-v2", "mathcase-visitor-case-v3", "mathcase-visitor-case-v4"]).has(packet?.schema_version) ||
        (draftBackup && (typeof packet.draft_question !== "string" || packet.draft_question.length > 40000)) ||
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
    if (draftBackup) {
      item.draftQuestion = packet.draft_question;
      item.checkedDraftQuestion = typeof packet.checked_draft_question === "string" ? packet.checked_draft_question : "";
      item.draftFromPhoto = packet.photo_was_attached === true;
    }
    const fullHistory = packet.schema_version === "mathcase-visitor-case-v3" || draftBackup && Object.hasOwn(packet,"guided_history");
    if (fullHistory) item.guidedChecks = await importGuidedHistory(packet.guided_history);

    // Import restores work. Prior results stay unverified historical records;
    // neither a modern draft nor a legacy file starts a check automatically.
    let claim = "";
    if (draftBackup) {
      claim = packet.draft_question;
      if (claim.trim()) item.pipeline = sharedNotChecked(claim,"",[],"file");
    } else if (packet.pipeline && typeof packet.pipeline === "object" && typeof packet.pipeline.claim === "string" &&
        packet.pipeline.claim.trim() && packet.pipeline.claim.length <= 4000) {
      claim = item.draftQuestion.trim() ? item.draftQuestion : packet.pipeline.originalQuestion || packet.pipeline.claim;
      item.draftQuestion = claim;
      item.pipeline = sharedNotChecked(claim, "", [], "file");
    }
    if (!fullHistory) {
      const entries = [];
      if (packet.pipeline && typeof packet.pipeline === "object" && !Array.isArray(packet.pipeline)) {
        const old = JSON.parse(JSON.stringify(packet.pipeline));
        entries.push({question:packet.statement,target:old.confirmedTarget || old.claim || "",pipeline:old,
          receipt:old.nativeReceipt || old.formalization?.native_receipt || null,origin:"legacy_case_file",imported_unverified:true,status:"UNVERIFIED_IMPORTED"});
      }
      for (const receipt of [packet.fraction_receipt,packet.receipt]) {
        if (receipt && typeof receipt === "object") entries.push({question:packet.statement,target:"",pipeline:null,
          receipt:JSON.parse(JSON.stringify(receipt)),origin:"legacy_attached_record",imported_unverified:true,status:"UNVERIFIED_IMPORTED"});
      }
      if (entries.length) item.guidedChecks = entries;
    }
    addCase(item);
    report("Imported as a new local case. Nothing in the file was executed. Imported history is not verified. Choose Check for the draft or Replay for an earlier record; some records need their original checker.");
    if (draftBackup) report("Backup opened as a separate question. Your latest draft is not checked; earlier records require explicit replay. No photo was stored or restored.");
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
  if (location.hash !== "#fraction-receipt" && !location.hash.startsWith("#fraction-receipt=")) return;
  const hash = location.hash;
  renderPipeline(null);
  elements["fraction-result"].hidden = true;
  try {
    await openFractionReceipt(MathCaseFractionReceipt.fromFragment(hash), hash);
  } catch (error) {
    if (location.hash !== hash) return;
    const detail = error instanceof Error && error.userMessage && error.message
      ? " " + error.message
      : " The receipt link is damaged and cannot be read.";
    openUncheckedShare("unreadable", "This fraction receipt link could not be verified." + detail);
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
  try { if (localStorage.getItem(event.key) !== event.newValue) return; } catch { return; }
  let item;
  try { item = readCase(event.newValue); } catch { return; }
  if (!item || event.key !== prefix + item.id || unsaved.has(item.id)) return;
  const local = active();
  if (item.id === activeId && document.activeElement === elements["pipeline-claim"] && draftNeedsCheck(local)
      && local.draftQuestion !== item.draftQuestion) {
    const preserved = {...JSON.parse(JSON.stringify(local)),id:crypto.randomUUID(),saveMode:"tab"};
    const photo = questionPhotos.get(activeId);
    if (photo) {
      questionPhotos.delete(activeId); photo.generation++; photo.reading=false;
      questionPhotos.set(preserved.id,photo);
    }
    cases.set(item.id,item); activeId="";
    addCase(preserved,elements["pipeline-claim"]);
    elements["draft-save-note"].textContent = "Another tab saved a different draft. Your text is kept here as a separate temporary question. Keep it or save a backup before closing.";
    return;
  }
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
    renderEarlierNotice(item);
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


// Explicit interpretation and manual sharing reuse the active case and the exact Python checker.
const guidedPreferenceKey = "mathcase.visitor.v1.assistant-preference";
const guidedProviders = new Set(["assistant", "claude", "gemini", "chatgpt", "codex"]);
let guidedSnapshot = null;
let guidedGeneration = 0;
function beginGuidedQuestion() {
  const question = elements["pipeline-claim"].value.trim();
  if (!question || question.length > 4000) { elements["guided-status"].textContent = "Use a question of 1 to 4000 characters. Your editable text was kept."; return; }
  let item = active();
  if (!item || (item.statement.trim() && item.statement.trim() !== question)) {
    item = newCase(question.slice(0, 60), question); item.guidedQuestion = question; addCase(item, elements["pipeline-claim"]);
  } else { updateCase(item.id, {statement: question, guidedQuestion: question, savedAt: new Date().toISOString()}); }
  guidedSnapshot = {caseId: item.id, question, generation: ++guidedGeneration};
  elements["guided-original"].textContent = question;
  elements["guided-target"].value = item.pipeline?.confirmedTarget || "";
  elements["guided-share-text"].value = question;
  try {
    const preference = localStorage.getItem(guidedPreferenceKey);
    if (guidedProviders.has(preference)) elements["guided-provider"].value = preference;
  } catch { /* Preference is optional. */ }
  elements["guided-review"].hidden = false;
  renderGuidedSourceForm(item.pipeline);
  renderGuidedHistory(item);
  elements["guided-status"].textContent = "Review a calculation below. Nothing has been shared or checked.";
  renderCases();
}
function currentGuidedSnapshot() {
  return guidedSnapshot && activeId === guidedSnapshot.caseId
    && elements["pipeline-claim"].value.trim() === guidedSnapshot.question;
}
elements["guided-begin"]?.addEventListener("click", beginGuidedQuestion);
elements["guided-cancel"]?.addEventListener("click", () => {
  guidedSnapshot = null;
  guidedGeneration += 1;
  elements["guided-review"].hidden = true;
  elements["guided-status"].textContent = "Stayed here. Your editable question was kept; nothing was shared.";
  editPipelineQuestion();
});
elements["guided-copy"]?.addEventListener("click", async () => {
  if (!currentGuidedSnapshot()) {
    elements["guided-status"].textContent = "Your question changed. Choose Work with this question again before copying."; return;
  }
  const text = elements["guided-share-text"].value;
  const provider = elements["guided-provider"].value;
  if (!text.trim() || text.length > 8000 || !guidedProviders.has(provider)) {
    elements["guided-status"].textContent = "Choose an app and preview 1 to 8000 characters before copying."; return;
  }
  try {
    await navigator.clipboard.writeText(text);
    if (elements["guided-remember"].checked) {
      try { localStorage.setItem(guidedPreferenceKey, provider); } catch { /* Never store permission or shared text. */ }
    }
    elements["guided-status"].textContent = "Copied exactly the text shown. Nothing was sent; paste it into your chosen app only if you want to.";
  } catch {
    elements["guided-status"].textContent = "Copy was refused or unavailable. Your question is kept; select the preview text to copy manually, or stay here.";
  }
});
elements["guided-check"]?.addEventListener("click", () => {
  if (!currentGuidedSnapshot()) {
    elements["guided-status"].textContent = "Your question changed. The old suggestion was not checked; choose Work with this question again."; return;
  }
  const target = elements["guided-target"].value.trim();
  if (!target) { elements["guided-status"].textContent = "Enter the exact calculation you want checked."; return; }
  elements["guided-status"].textContent = "Checking only your confirmed calculation, not an assistant's surrounding explanation.";
  void startLocalPipeline({...guidedSnapshot, confirmedTarget: target});
});


// Source-owned typed forms extend the same checkpoint and case, never parse mathematics here.
let typedGuidedDraft = null;
function renderGuidedSourceForm(state) {
  const panel = elements["guided-source-form"];
  if (!panel) return;
  const form = state?.formalization?.guided_form;
  panel.hidden = form?.schema !== "mathcase-guided-form-v1" || form.kind !== "single_discount" || !state.checkpoint;
  typedGuidedDraft = null;
  elements["guided-source-confirm"].hidden = true;
  if (panel.hidden) return;
  const fields = form.fields.filter(field => typeof field.name === "string" && ["decimal", "choice"].includes(field.type));
  elements["guided-source-fields"].replaceChildren(...fields.map(field => {
    const label = document.createElement("label"); label.textContent = field.label;
    const input = document.createElement(field.type === "choice" ? "select" : "input");
    input.name = field.name;
    if (field.type === "choice") {
      const empty = document.createElement("option"); empty.value = ""; empty.textContent = "Choose…";
      input.appendChild(empty);
      for (const choice of field.options || []) {
        const option = document.createElement("option"); option.value = choice.value; option.textContent = choice.label;
        input.appendChild(option);
      }
    } else { input.type = "text"; input.inputMode = "decimal"; input.maxLength = 100; }
    input.value = field.initial_value || "";
    input.addEventListener("input", () => { typedGuidedDraft = null; elements["guided-source-confirm"].hidden = true; });
    label.appendChild(input); return label;
  }));
  elements["guided-source-proposal"].textContent = form.review_message || "";
}
function readGuidedSourceInputs() {
  const result = {kind: "single_discount"};
  for (const input of elements["guided-source-fields"].querySelectorAll("input, select")) {
    if (input.value !== "") result[input.name] = input.value;
  }
  // Optional tax fields are submitted only for the source-defined tax target.
  if (result.target !== "tax_inclusive_total") { delete result.tax_percent; delete result.tax_treatment; }
  return result;
}
async function continueTypedGuidance(confirm) {
  const item = active(); const current = item?.pipeline;
  if (!currentGuidedSnapshot() || !current?.checkpoint || pipelineRunning) return;
  const values = JSON.stringify(readGuidedSourceInputs());
  if (confirm && (!typedGuidedDraft || typedGuidedDraft.values !== values)) return;
  const generation = guidedGeneration, id = item.id, question = elements["pipeline-claim"].value.trim();
  const binding = JSON.stringify(current);
  pipelineRunning = true;
  elements["guided-source-review"].disabled = true; elements["guided-source-confirm"].disabled = true;
  try {
    const next = await window.MathCasePipeline.continueQuestion(current, confirm ? "accept_formalization" : "clarify_claim",
      confirm ? null : {guided_inputs: JSON.parse(values)});
    if (id !== activeId || generation !== guidedGeneration || question !== elements["pipeline-claim"].value.trim()
        || values !== JSON.stringify(readGuidedSourceInputs()) || binding !== JSON.stringify(active()?.pipeline)) {
      elements["guided-status"].textContent = "Your question or values changed. The reply was ignored; your edits were kept."; return;
    }
    if (next.pipelineId !== current.pipelineId || next.claim !== current.claim) throw new Error("The source returned a different question; your saved result was kept.");
    if (!confirm && next.nativeReceipt) throw new Error("A proposed interpretation must not contain a checked receipt.");
    const history = [...(item.guidedChecks || [])];
    if (!history.some(entry => JSON.stringify(entry.pipeline) === binding)) history.push({origin: "previous_saved_result", question: item.statement, pipeline: JSON.parse(binding), receipt: current.nativeReceipt || null});
    updateCase(id, {pipeline: next, guidedChecks: history, savedAt: new Date().toISOString()});
    renderPipeline(next);
    renderGuidedHistory(active());
    typedGuidedDraft = confirm ? null : {values};
    elements["guided-source-proposal"].textContent = next.formalization?.proposed_meaning || next.teaching;
    elements["guided-source-confirm"].hidden = confirm || next.status !== "FORMALIZATION_PROPOSED";
    elements["guided-status"].textContent = confirm ? "Checked only the confirmed interpretation shown in this case." : "Review the source's interpretation. No calculation has been checked yet.";
  } catch (error) { elements["guided-status"].textContent = error.message || "The source could not continue. Your question and saved evidence were kept."; }
  finally { pipelineRunning = false; elements["guided-source-review"].disabled = false; elements["guided-source-confirm"].disabled = false; }
}
elements["guided-source-review"]?.addEventListener("click", () => void continueTypedGuidance(false));
elements["guided-source-confirm"]?.addEventListener("click", () => void continueTypedGuidance(true));

elements["pipeline-parent-start"]?.addEventListener("click", () => void requestWorkedExplanation("", {mode: "parent_fraction", stage: "choose_method"}));
elements["pipeline-parent-reveal"]?.addEventListener("click", () => void requestWorkedExplanation("", {mode: "parent_fraction", stage: "reveal", worksheet_method: "fraction_strips"}));
elements["pipeline-parent-other"]?.addEventListener("click", () => void requestWorkedExplanation("", {mode: "parent_fraction", stage: "choose_method", worksheet_method: "other", worksheet_method_text: elements["pipeline-parent-description"].value}));

function renderGuidedHistory(item) {
  const panel = elements["guided-history"]; if (!panel) return;
  // A shared checked result can belong to distinct routes or failed attempts.
  const entries = (Array.isArray(item?.guidedChecks) ? item.guidedChecks : []).filter(entry => entry && typeof entry === "object");
  panel.hidden = !entries.length;
  elements["guided-history-entries"].replaceChildren(...entries.map(entry => {
    const receipt = entry.pipeline?.nativeReceipt || entry.receipt;
    const section = document.createElement("section");
    const wording = document.createElement("p");
    wording.textContent = ((entry.imported === true || entry.origin === "imported_saved_result") ? "Imported wording, not checked: " : "Earlier saved result, not rerun: ") + (entry.pipeline?.answer?.headline || entry.answer || entry.pipeline?.formalization?.exact_target || entry.target || "Saved calculation");
    const fingerprint = document.createElement("code"); fingerprint.textContent = receipt?.receipt_sha256 || "No receipt recorded for this saved step.";
    const button = document.createElement("button"); button.type = "button"; button.className = "secondary"; button.textContent = "Replay this earlier receipt"; button.hidden = !receipt;
    const status = document.createElement("p"); status.setAttribute("role", "status");
    button.addEventListener("click", async () => {
      button.disabled = true; status.textContent = "Replaying only this saved receipt…";
      try {
        const result = await window.MathCasePyodide.replayReceipt(receipt);
        status.textContent = guidedHistoryReplayWording(result, receipt, (entry.imported === true || entry.origin === "imported_saved_result"));
      } catch { status.textContent = "Replay was unavailable. Your saved evidence was kept; no verification was recorded."; }
      finally { button.disabled = false; }
    });
    section.appendChild(wording); section.appendChild(fingerprint); section.appendChild(button); section.appendChild(status); return section;
  }));
}

function guidedHistoryReplayWording(result, receipt, imported) {
  if (!result?.refused && result?.data?.verdict === "HISTORICAL_INTEGRITY_MATCH"
      && result.data.check_class === "historical_saved_receipt" && result.data.mathematical_replay === false
      && result.data.downstream_use === "FRESH_CHECK_REQUIRED") {
    return "Historical record integrity matched. No mathematical replay was performed. A fresh check is required before reusing this result.";
  }
  if (result?.refused || result?.data?.verdict !== "RECEIPT_VERIFIED") return "This earlier receipt was refused. No verification was recorded.";
  const labels = [result.data.check_class, result.data.evidence_class, receipt?.evidence_class].flat();
  if (labels.includes("historical_saved_receipt") || receipt?.schema === "mathcase-guided-receipt-v1") {
    return "Saved-record receipt verified. This reopens historical evidence; no independent mathematical recomputation is claimed. Imported wording and the current answer are not verified by this replay.";
  }
  return imported ? "Receipt verified. Imported wording and the current answer are not verified by this replay."
    : "Receipt verified for this earlier calculation. The original wording and current answer were not rerun.";
}
function editPipelineQuestion() {
  if (elements["pipeline-entry"]) elements["pipeline-entry"].open = true;
  elements.board?.classList?.add?.("question-expanded");
  elements["pipeline-claim"].focus({preventScroll:true});
  elements["pipeline-claim"].scrollIntoView?.({block:"nearest"});
}
elements["pipeline-edit-question"]?.addEventListener("click", editPipelineQuestion);
elements["pipeline-show-steps"]?.addEventListener("click", () => {
  elements["pipeline-worked-steps"].open = true;
  elements["pipeline-worked-steps"].querySelector("summary").focus({preventScroll:true});
  elements["pipeline-worked-steps"].scrollIntoView({block:"nearest"});
});
elements["pipeline-quick-save"]?.addEventListener("click", () => elements["export-case"].click());
elements["keep-case"]?.addEventListener("click", () => {
  captureCurrentDraft();
  const item = active();
  if (!item) return;
  try {
    localStorage.setItem(keepPreferenceKey,"yes");
    if (localStorage.getItem(keepPreferenceKey) !== "yes") throw new Error("Keep preference not saved");
    browserKeepEnabled = true;
  } catch { unsaved.add(item.id); showSaveState(); return; }
  item.saveMode = "browser";
  save(item); renderCases();
});
elements["temporary-mode"]?.addEventListener("click", () => {
  captureCurrentDraft(); browserKeepEnabled = false;
  try { localStorage.removeItem(keepPreferenceKey); } catch { /* Current tab still switches to temporary work. */ }
  const previous = active(), created = newCase();
  const item = {...JSON.parse(JSON.stringify(previous)),id:created.id,saveMode:"tab",savedAt:created.savedAt};
  copyQuestionPhoto(previous.id,item.id);
  addCase(item,elements["pipeline-claim"]);
});
elements["continue-work"]?.addEventListener("click", continueKeptWork);
elements["discard-tab-case"]?.addEventListener("click", () => {
  if (active()?.saveMode === "tab") removeCase(activeId);
});
elements["pipeline-copy-answer"]?.addEventListener("click", async () => {
  const item = active(), state = item?.pipeline;
  if (!state) return;
  const text = [state.originalQuestion || state.claim, elements["pipeline-answer-headline"].textContent,
    elements["pipeline-first-reason"].textContent, elements["pipeline-answer-note"].textContent,
    ...sourceInterpretationRows(state).map(([label,value]) => `${label}: ${value}`),
    sourceInterpretationRows(state).length ? sourceInterpretationNote(state) : ""]
    .filter((line, index, lines) => line && lines.indexOf(line) === index).join("\n\n");
  try {
    await navigator.clipboard.writeText(text);
    if (active()?.pipeline === state) elements["pipeline-copy-answer-status"].textContent = "Full answer copied, including its scope.";
  } catch {
    if (active()?.pipeline !== state) return;
    const field = elements["pipeline-copy-answer-text"];
    field.value = text; field.hidden = false;
    elements["pipeline-copy-answer-label"].hidden = false;
    field.focus(); field.select();
    elements["pipeline-copy-answer-status"].textContent = "Copy is unavailable here. The full text is selected below; use your browser's Copy command.";
  }
});

// Reuse the same clarification control after the answer, rather than above every result.
if (elements["pipeline-guided"] && elements["pipeline-result"]?.after) elements["pipeline-result"].after(elements["pipeline-guided"]);

elements["pipeline-clarify-question"]?.addEventListener("click", () => {
  elements["pipeline-guided"].open = true;
  beginGuidedQuestion();
  elements["guided-begin"].focus({preventScroll:true});
  elements["pipeline-guided"].scrollIntoView({block:"nearest"});
});
