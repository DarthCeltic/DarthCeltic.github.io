"use strict";

// The board is a client of the same Python pipeline used by source and host.
// There is no JavaScript checker fallback: a failed Pyodide load is visible and
// performs no mathematical check.
window.MathCasePipeline = (() => {
  const AI_GUIDANCE = {
    role: "Helper for the person, not a judge",
    mustPreserve: ["the original wording", "every number and unit", "the stated assumptions"],
    mayDo: ["explain each step", "ask about missing information", "propose an exact Lean statement for review"],
    mustNotDo: ["invent missing numbers", "change the question", "call an answer verified without a receipt"]
  };
  const CHECKER_LABELS = {
    "bounded-concrete-math": "exact computation",
    "rational-arithmetic": "exact fraction arithmetic",
    "polynomial-derivative": "exact polynomial computation",
    "two-traveler-motion": "exact motion calculation"
  };
  async function digest(value) {
    const bytes = new TextEncoder().encode(String(value));
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  function topicFromClaim(claim) {
    const text = String(claim || "").toLowerCase();
    if (/\b(?:integral|module) lattices?\b|\blattice[- ]based\b/u.test(text)) {
      return { problemCategory: "Lattice mathematics", problemSubcategory: "lattice family, parameters, and hypotheses" };
    }
    if (/\briemann (?:zeta|hypothesis)\b/u.test(text)) {
      return { problemCategory: "Number theory", problemSubcategory: "analytic functions and their zeros" };
    }
    if (/\b(?:derivative|integral|limit|continuous)\b/u.test(text)) {
      return { problemCategory: "Calculus", problemSubcategory: "domain, hypotheses, and quantified conclusion" };
    }
    if (/\b(?:triangle|angle|circle|distance|geometry)\b/u.test(text)) {
      return { problemCategory: "Geometry", problemSubcategory: "diagram, quantities, and invariants" };
    }
    if (/\b(?:probability|chance|random|expected)\b/u.test(text)) {
      return { problemCategory: "Probability", problemSubcategory: "sample space and event" };
    }
    if (/\b(?:graph|vertex|vertices|edge|coloring|path)\b/u.test(text)) {
      return { problemCategory: "Discrete mathematics", problemSubcategory: "objects, constraints, and finite search" };
    }
    if (/\b(?:prime|divides|divisor|integer|number)\b/u.test(text)) {
      return { problemCategory: "Number theory", problemSubcategory: "definitions and divisibility" };
    }
    if (/\b(?:=|equals|plus|times|calculate|compute|evaluate|what\s+is)\b/u.test(text)) {
      return { problemCategory: "Arithmetic", problemSubcategory: "closed exact arithmetic" };
    }
    return { problemCategory: "Not classified yet", problemSubcategory: "needs a clearer question" };
  }
  function guidanceFor(formalization, data) {
    const raw = formalization.ai_guidance || data.ai_guidance;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return AI_GUIDANCE;
    return {
      role: raw.role || "MathCase helper",
      mustPreserve: raw.mustPreserve || raw.must_preserve || [],
      mayDo: raw.mayDo || raw.may_do || [],
      mustNotDo: raw.mustNotDo || raw.must_not_do || []
    };
  }
  function checkerLabel(identifier) {
    const value = String(identifier || "");
    if (Object.values(CHECKER_LABELS).includes(value)) return value;
    const normalized = value.replace(/-v\d+$/u, "").replace(/^mathcase-/u, "");
    return CHECKER_LABELS[normalized] || "exact computation";
  }
  function receiptCheckerLabel(receipt, formalization) {
    const caseId = receipt?.case_id || formalization?.native_case_id;
    const schema = receipt?.schema;
    const identifier = caseId || schema || "";
    return checkerLabel(identifier);
  }
  function unavailable(claim, error) {
    const diagnostics = window.MathCasePyodide?.diagnostics?.() || {};
    const code = error?.code || "BROWSER_ENGINE_UNAVAILABLE";
    return {
      schema: "mathcase-plain-pipeline-browser-v2",
      claim, ...topicFromClaim(claim), status: "ENGINE_UNAVAILABLE",
      deterministicVerdict: "NOT_CHECKED", formalTarget: "", leanSource: "", claimSha256: "",
      teaching: "The pinned browser Python engine could not load, so MathCase checked nothing. Retry when the source bundle and Pyodide are available.",
      breakdown: [
        `Engine status: ${code}.`,
        `Pinned source revision: ${diagnostics.sourceRevision || "not available"}.`,
        "No arithmetic, proof, or receipt was produced."
      ],
      questions: ["Retry the browser engine load?"],
      answer: { headline: "Browser engine unavailable", rows: [["Reason", code], ["Checked", "Nothing"]] },
      aiGuidance: AI_GUIDANCE,
      events: [{ type: "intake", claim }, { type: "engine_unavailable", code }],
      browserEngine: { ...diagnostics, errorCode: code, error: error?.message || String(error) }
    };
  }
  function project(result) {
    const data = result?.data || {};
    const pipeline = data.pipeline || {};
    const formalization = pipeline.formalization || {};
    const receipt = formalization.native_receipt;
    const verdict = formalization.deterministic_verdict || "NOT_INTERPRETED";
    const answer = receipt
      ? { headline: formalization.plain_answer || "Checked result available", rows: [
        ["Verdict code", verdict],
        ["Receipt SHA-256", receipt.receipt_sha256 || ""],
        ["Method", receiptCheckerLabel(receipt, formalization)]
      ] }
      : { headline: formalization.plain_answer || formalization.teaching || (formalization.formal_target ? "Ready to check with Lean" : "Needs your interpretation"), rows: formalization.formal_target ? [["Statement to check", formalization.formal_target]] : [] };
    const guidance = data.question_guidance || {};
    return {
      ...pipeline, schema: pipeline.schema || "mathcase-plain-pipeline-browser-v2",
      pipelineId: pipeline.pipeline_id, problemCategory: formalization.problem_category,
      problemSubcategory: formalization.problem_subcategory, status: pipeline.status,
      plainAnswer: typeof formalization.plain_answer === "string" ? formalization.plain_answer : "",
      deterministicVerdict: verdict, formalTarget: formalization.formal_target || "",
      leanSource: formalization.lean_source || "", teaching: String(formalization.teaching || "I need one clear interpretation before I can continue.")
        .replace(/deterministic pre-check/gi, "exact typed check")
        .replace(/open formalization/gi, "needs a clearer question")
        .replace(/objects, assumptions, and conclusion/gi, "quantities, conditions, and result"),
      breakdown: formalization.breakdown || [], questions: formalization.questions || guidance.matches?.map((item) =>
        `Review ${item.title || checkerLabel(item.case_id)}.`) || [],
      explanation: formalization.explanation || null,
      checkpoint: data.checkpoint || null,
      answer, aiGuidance: guidanceFor(formalization, data), receipt: data.receipt || null,
      nativeReceipt: receipt || null, receiptSha256: receipt?.receipt_sha256 || data.receipt?.receipt_sha256 || "",
      checkedBy: receipt ? receiptCheckerLabel(receipt, formalization) : "",
      scoreboardStatus: receipt ? "checked_right" : (formalization.teaching && formalization.questions ? "declined_useful_reason" : "declined_no_route"),
      browserEngine: result.browser_engine || window.MathCasePyodide?.diagnostics?.() || {}
    };
  }
  async function start(claim) {
    const text = String(claim || "").trim();
    if (!text || text.length > 4_000) throw new Error("Write between 1 and 4000 characters.");
    try {
      return project(await window.MathCasePyodide.startPipeline(text));
    } catch (error) {
      const state = unavailable(text, error);
      state.claimSha256 = await digest(text);
      return state;
    }
  }
  async function continueQuestion(state, action, note = null) {
    if (!state?.checkpoint || !state.pipelineId) throw new Error("Run this question first to start a resumable explanation.");
    if (!["request_explanation", "clarify_claim", "accept_formalization"].includes(action)) throw new Error("This browser action is not supported.");
    const payload = { pipeline_id: state.pipelineId, checkpoint: state.checkpoint, action };
    if (note !== null) payload.note = JSON.stringify(note);
    const result = await window.MathCasePyodide.continuePipeline(payload);
    if (result?.refused || !result?.data?.pipeline) {
      throw new Error(result?.why || "The source could not continue this explanation. Your saved answer was kept.");
    }
    return project(result);
  }
  async function explain(state, level, followUpId = "") {
    return continueQuestion(state, "request_explanation", { level, follow_up_id: followUpId });
  }
  return { start, explain, continueQuestion, digest, topicFromClaim, checkerLabel };
})();
