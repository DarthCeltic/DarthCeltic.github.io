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
    return {};
  }
  function fractionText(value) {
    if (!value || typeof value !== "object" || value.numerator === undefined || value.denominator === undefined) {
      return String(value ?? "");
    }
    const numerator = String(value.numerator);
    const denominator = String(value.denominator);
    return denominator === "1" ? numerator : `${numerator}/${denominator}`;
  }
  function decimalText(value) {
    if (!value || typeof value !== "object") return String(value ?? "");
    const numerator = Number(value.numerator);
    const denominator = Number(value.denominator);
    if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) return fractionText(value);
    const rendered = (numerator / denominator).toFixed(5).replace(/0+$/u, "").replace(/\.$/u, "");
    return rendered || "0";
  }
  function resultText(value) {
    if (value && typeof value === "object") {
      if (value.numerator !== undefined && value.denominator !== undefined) return fractionText(value);
      if (value.coefficient) return `${fractionText(value.coefficient)}π`;
      if (value.left !== undefined && value.right !== undefined) return `${value.left} = ${value.right}`;
    }
    return String(value ?? "");
  }
  function isValueQuestion(formalization) {
    const words = String(formalization?.original_words || formalization?.native_inputs?.claim || "").trim();
    return /^(?:what|how much|compute|calculate|evaluate)\b/i.test(words);
  }
  function arithmeticQuestionText(formalization, receipt) {
    const claim = String(receipt.normalized_claim || formalization?.native_inputs?.claim || "").trim();
    if (!claim) return `${receipt.left} = ${receipt.right}`;
    return claim
      .replace(/\s+/gu, " ")
      .replace(/\s*=\s*/gu, " = ")
      .trim();
  }
  function plainAnswer(formalization, receipt, claim) {
    const schema = String(receipt.schema || "");
    const operation = receipt.operation;
    if (receipt.verdict === "PARITY_VERIFIED") {
      return "True \u2014 the sum of two odd numbers is even";
    }
    if (receipt.verdict === "PARITY_CLAIM_FALSE") {
      return "False \u2014 the sum of two odd numbers is not always even";
    }
    if (receipt.left !== undefined && receipt.right !== undefined &&
        (schema.includes("rational-equality") || String(receipt.verdict || "").startsWith("ARITHMETIC_"))) {
      const equal = receipt.verdict === "ARITHMETIC_TRUE";
      const valueContext = formalization?.original_words
        ? formalization
        : { ...formalization, original_words: claim };
      if (isValueQuestion(valueContext)) return arithmeticQuestionText(valueContext, receipt);
      return `${equal ? "True" : "False"} \u2014 ${receipt.left} ${equal ? "=" : "\u2260"} ${receipt.right}`;
    }
    if (Array.isArray(receipt.roots)) return `Roots: ${receipt.roots.join(" and ")}`;
    if (Array.isArray(receipt.factors)) {
      const input = receipt.input?.n || formalization.native_inputs?.n || "the number";
      const factors = receipt.factors.map((factor) => {
        const prime = String(factor.prime);
        return Number(factor.exponent) === 1 ? prime : `${prime}^${factor.exponent}`;
      }).join(" × ");
      return `${input} = ${factors}`;
    }
    const probability = receipt.exact_probability || (schema.includes("binomial-probability") ? receipt.result : null);
    if (probability) return `Probability: ${fractionText(probability)}`;
    const input = receipt.arguments || receipt.input || formalization.native_inputs?.arguments || {};
    if (operation === "is_prime") {
      return `${receipt.result ? "True" : "False"} — ${input.n} is ${receipt.result ? "" : "not "}prime`;
    }
    if (operation === "is_composite") {
      return `${receipt.result ? "True" : "False"} — ${input.n} is ${receipt.result ? "" : "not "}composite`;
    }
    if (operation === "is_divisible") {
      return `${receipt.result ? "True" : "False"} — ${input.a} is ${receipt.result ? "" : "not "}divisible by ${input.b}`;
    }
    if (operation === "integer_sqrt") return `√${input.n} = ${receipt.result}`;
    if (operation === "factorial") return `${input.n}! = ${receipt.result}`;
    if (operation === "choose") return `Choices: ${receipt.result}`;
    if (operation === "gcd" || operation === "lcm") return `${operation}(${input.a}, ${input.b}) = ${receipt.result}`;
    if (operation === "percent") return `${input.percent}% of ${input.amount} = ${fractionText(receipt.result)}`;
    if (operation === "mean") return `Mean: ${fractionText(receipt.result)}`;
    if (operation === "circle_area") return `Area: ${resultText(receipt.result)}`;
    if (operation === "unit_convert") {
      return `${input.value} ${input.from_unit} = ${decimalText(receipt.result)} ${input.to_unit}`;
    }
    if (receipt.result !== undefined) return `Result: ${resultText(receipt.result)}`;
    return "Checked result available";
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
      ? { headline: plainAnswer(formalization, receipt, pipeline.claim), rows: [
        ["Verdict code", verdict],
        ["Receipt SHA-256", receipt.receipt_sha256 || ""],
        ["Case", formalization.native_case_id || "typed connector"]
      ] }
      : { headline: formalization.formal_target ? "Ready to check with Lean" : "Needs your interpretation", rows: formalization.formal_target ? [["Statement to check", formalization.formal_target]] : [] };
    const guidance = data.question_guidance || {};
    return {
      ...pipeline, schema: pipeline.schema || "mathcase-plain-pipeline-browser-v2",
      pipelineId: pipeline.pipeline_id, problemCategory: formalization.problem_category,
      problemSubcategory: formalization.problem_subcategory, status: pipeline.status,
      deterministicVerdict: verdict, formalTarget: formalization.formal_target || "",
      leanSource: formalization.lean_source || "", teaching: formalization.teaching || "Review the interpretation before continuing.",
      breakdown: formalization.breakdown || [], questions: formalization.questions || guidance.matches?.map((item) => `Review ${item.title || item.case_id}.`) || [],
      answer, aiGuidance: guidanceFor(formalization, data), receipt: data.receipt || null,
      nativeReceipt: receipt || null, receiptSha256: receipt?.receipt_sha256 || data.receipt?.receipt_sha256 || "",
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
  return { start, digest, topicFromClaim };
})();
