"use strict";

// A tiny browser-side companion to the MCP pipeline. It deliberately supports
// the same conservative arithmetic language and never sends claim text over
// the network. General language stays a teaching/review step.
window.MathCasePipeline = (() => {
  const equality = /^\s*(?:what\s+is|show\s+that|prove\s+that|check\s+whether)?\s*(.*?)\s*(?:=|equals|is\s+equal\s+to)\s*(.*?)\s*[.!?]?\s*$/iu;
  const expressionQuestion = /^\s*(?:what\s+is|calculate|compute|evaluate)\s+([0-9\s()+*^]+)\s*[?!.]?\s*$/iu;

  function tokens(text) {
    const compact = text.replace(/\s+/gu, "");
    if (!compact || compact.length > 240 || !/^[0-9()+*^]+$/u.test(compact)) return null;
    const result = [];
    let index = 0;
    while (index < compact.length) {
      const digit = compact.slice(index).match(/^\d+/u);
      if (digit) { result.push(digit[0]); index += digit[0].length; continue; }
      result.push(compact[index++]);
    }
    return result;
  }

  function parseArithmetic(text) {
    const values = tokens(text);
    if (!values) return null;
    let index = 0;
    const peek = () => values[index];
    const primary = () => {
      if (peek() === "(") {
        index++;
        const value = additive();
        if (peek() !== ")") throw new Error("paren");
        index++;
        return value;
      }
      if (!/^\d+$/u.test(peek() || "")) throw new Error("number");
      const value = BigInt(values[index++]);
      if (value > 10n ** 100n) throw new Error("number-limit");
      return value;
    };
    const power = () => {
      const left = primary();
      if (peek() !== "^") return left;
      index++;
      const exponent = power();
      if (exponent > 100n || (left !== 0n && left !== 1n && String(left).length * Number(exponent || 1n) > 100)) throw new Error("power-limit");
      const value = left ** exponent;
      if (value > 10n ** 100n) throw new Error("result-limit");
      return value;
    };
    const multiplicative = () => {
      let value = power();
      while (peek() === "*") { index++; value *= power(); if (value > 10n ** 100n) throw new Error("result-limit"); }
      return value;
    };
    function additive() {
      let value = multiplicative();
      while (peek() === "+") { index++; value += multiplicative(); if (value > 10n ** 100n) throw new Error("result-limit"); }
      return value;
    }
    try {
      const value = additive();
      if (index !== values.length) return null;
      return { value, compact: values.join("") };
    } catch { return null; }
  }

  async function digest(text) {
    const bytes = new TextEncoder().encode(text);
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  function review(claim) {
    return {
      schema: "mathcase-plain-pipeline-v1",
      claim,
      status: "NEEDS_FORMALIZATION_REVIEW",
      deterministicVerdict: "NOT_INTERPRETED",
      formalTarget: "",
      leanSource: "",
      teaching: "I did not find a unique safe proposition. Define the objects, assumptions, and exact conclusion before asking Lean to check it.",
      questions: ["What are the variables and domains?", "Which assumptions matter?", "What exact statement should Lean check?"],
      events: [{ type: "intake", claim }]
    };
  }

  async function start(claim) {
    const text = String(claim || "").trim();
    if (!text || text.length > 4000) throw new Error("Write between 1 and 4000 characters.");
    let match = equality.exec(text);
    if (!match) {
      const question = expressionQuestion.exec(text);
      if (question) {
        const parsed = parseArithmetic(question[1]);
        if (parsed) match = [text, question[1], String(parsed.value)];
      }
    }
    if (!match) {
      const state = review(text);
      state.claimSha256 = await digest(text);
      return state;
    }
    const left = parseArithmetic(match[1]);
    const right = parseArithmetic(match[2]);
    if (!left || !right) {
      const state = review(text);
      state.teaching = "I recognized an equality shape, but one side is outside the small exact arithmetic language. I left it unchanged for review.";
      state.claimSha256 = await digest(text);
      return state;
    }
    const target = `(${left.compact.replaceAll("^", " ^ ").replaceAll("*", " * ").replaceAll("+", " + ")} : Nat) = ${right.compact.replaceAll("^", " ^ ").replaceAll("*", " * ").replaceAll("+", " + ")}`;
    const trueClaim = left.value === right.value;
    const source = `import Mathlib\n\ntheorem mathcase_pipeline_claim : ${target} := by\n  ${trueClaim ? "norm_num" : "-- norm_num should reject this false target"}\n`;
    const state = {
      schema: "mathcase-plain-pipeline-v1",
      claim: text,
      status: "READY_FOR_LEAN_CHECK",
      deterministicVerdict: trueClaim ? "DETERMINISTIC_CHECKED_TRUE" : "DETERMINISTIC_CHECKED_FALSE",
      formalTarget: target,
      leanSource: source,
      teaching: `I parsed natural-number arithmetic and evaluated it exactly: left = ${left.value}, right = ${right.value}. This is a deterministic pre-check, not a Lean kernel receipt. The generated source is a candidate for the pinned checker.`,
      questions: ["Does the natural-number interpretation match what you meant?", "Run the generated source in the pinned Lean environment for a kernel receipt."],
      events: [{ type: "intake", claim: text }]
    };
    state.claimSha256 = await digest(text);
    state.formalTargetSha256 = await digest(target);
    state.leanSourceSha256 = await digest(source);
    return state;
  }

  return { start, digest };
})();



