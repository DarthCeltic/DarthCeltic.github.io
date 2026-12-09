"use strict";

// The board is a client of the same Python pipeline used by source and host.
// There is no JavaScript checker fallback: a failed Pyodide load is visible and
// performs no mathematical check. askHost() is the one network call, made only when
// a visitor presses "Ask the MathCase host"; it returns what the host's plain-question
// door answered, unchanged.
window.MathCasePipeline = (() => {
  const AI_GUIDANCE = {
    role: "Helper for the person, not a judge",
    mustPreserve: ["the original wording", "every number and unit", "the stated assumptions"],
    mayDo: ["explain each step", "ask about missing information", "propose an exact Lean statement for review"],
    mustNotDo: ["invent missing numbers", "change the question", "call an answer verified without a receipt"]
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
  function checkerLabel(receipt, formalization) {
    const caseId = receipt?.case_id || formalization?.native_case_id;
    if (caseId) return caseId;
    const schema = receipt?.schema;
    if (schema) return schema.replace(/-v\d+$/u, "");
    return "registered checker";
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
        ["Case", formalization.native_case_id || "typed connector"]
      ] }
      : { headline: formalization.plain_answer || formalization.teaching || (formalization.formal_target ? "Ready to check with Lean" : "Needs your interpretation"), rows: formalization.formal_target ? [["Statement to check", formalization.formal_target]] : [] };
    const guidance = data.question_guidance || {};
    return {
      ...pipeline, schema: pipeline.schema || "mathcase-plain-pipeline-browser-v2",
      pipelineId: pipeline.pipeline_id, problemCategory: formalization.problem_category,
      problemSubcategory: formalization.problem_subcategory, status: pipeline.status,
      deterministicVerdict: verdict, formalTarget: formalization.formal_target || "",
      leanSource: formalization.lean_source || "", teaching: String(formalization.teaching || "I need one clear interpretation before I can continue.")
        .replace(/deterministic pre-check/gi, "exact typed check")
        .replace(/open formalization/gi, "needs a clearer question")
        .replace(/objects, assumptions, and conclusion/gi, "quantities, conditions, and result"),
      breakdown: formalization.breakdown || [], questions: formalization.questions || guidance.matches?.map((item) => `Review ${item.title || item.case_id}.`) || [],
      answer, aiGuidance: guidanceFor(formalization, data), receipt: data.receipt || null,
      nativeReceipt: receipt || null, receiptSha256: receipt?.receipt_sha256 || data.receipt?.receipt_sha256 || "",
      checkedBy: receipt ? checkerLabel(receipt, formalization) : "",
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
  const HOST_ENDPOINT = "https://mathcase-mcp.onrender.com/mcp";
  const HOST_SCHEMA = "mathcase-plain-question-v1";
  const REPLAY_COMMAND = "python scripts/mathcase_case_cli.py replay";

  function hostFailure(code, message) {
    const error = new Error(message);
    error.code = code;
    return error;
  }

  // Ask the public host one plain question. The answer, the working, the limit
  // and the receipt are the host's own fields; nothing is added or reworded
  // here. A host that does not answer, or answers in another shape, is an
  // error, never an invented answer.
  async function askHost(question, options = {}) {
    const text = String(question || "").trim();
    if (!text) throw hostFailure("QUESTION_EMPTY", "Write a question first.");
    const fetchImpl = options.fetch || globalThis.fetch;
    const endpoint = options.endpoint || HOST_ENDPOINT;
    let response;
    try {
      response = await fetchImpl(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json, text/event-stream" },
        body: JSON.stringify({
          jsonrpc: "2.0", id: 1, method: "tools/call",
          params: { name: "mathcase_plain_question", arguments: { claim: text } }
        }),
        signal: options.signal
      });
    } catch (error) {
      if (error && error.name === "AbortError") throw hostFailure("HOST_TIMEOUT", "The host did not answer in time. A sleeping free host can take up to a minute; try again.");
      throw hostFailure("HOST_UNREACHABLE", "The MathCase host could not be reached. Nothing was checked.");
    }
    if (!response.ok) throw hostFailure("HOST_HTTP_" + response.status, "The MathCase host answered with an error (" + response.status + "). Nothing was checked.");
    let message;
    try { message = await response.json(); } catch (error) { throw hostFailure("HOST_REPLY_UNREADABLE", "The host's reply could not be read. Nothing was checked."); }
    if (message && message.error) throw hostFailure("HOST_REFUSED", "The host refused the request: " + String(message.error.message || "no reason given") + ".");
    const result = message && message.result;
    const data = result && result.structuredContent && result.structuredContent.data;
    if (!data || data.schema !== HOST_SCHEMA || typeof data.answer_sentence !== "string") {
      throw hostFailure("HOST_REPLY_UNEXPECTED", "The host replied in a form this page does not recognise. Nothing was checked.");
    }
    const receipt = data.receipt && typeof data.receipt === "object" ? data.receipt : null;
    const sha = receipt && typeof data.receipt_sha256 === "string" ? data.receipt_sha256 : "";
    const fileName = sha ? "mathcase-receipt-" + sha.slice(0, 12) + ".json" : "";
    return {
      question: text,
      answerSentence: data.answer_sentence,
      howWorked: Array.isArray(data.how_worked) ? data.how_worked.map(String) : [],
      notChecked: typeof data.not_checked === "string" ? data.not_checked : "",
      status: typeof data.status === "string" ? data.status : "",
      questions: Array.isArray(data.questions) ? data.questions.map(String) : [],
      receipt,
      receiptText: receipt ? JSON.stringify(receipt, null, 2) + "\n" : "",
      receiptSha256: sha,
      receiptFileName: fileName,
      replayCommand: receipt ? REPLAY_COMMAND + " " + fileName : ""
    };
  }


  return { start, digest, topicFromClaim, askHost, HOST_ENDPOINT };
})();
