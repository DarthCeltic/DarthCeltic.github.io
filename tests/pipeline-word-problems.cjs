"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function loadPipeline(engine) {
  const source = fs.readFileSync(path.join(__dirname, "..", "mathcase", "visitor", "pipeline.js"), "utf8");
  const context = {
    window: { MathCasePyodide: engine },
    crypto: globalThis.crypto,
    TextEncoder
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  return context.window.MathCasePipeline;
}

test("the browser pipeline fails closed when the Python engine is unavailable", async () => {
  const pipeline = loadPipeline({
    diagnostics: () => ({ sourceRevision: "test-revision", status: "FAILED" }),
    startPipeline: async () => {
      const error = new Error("source file missing");
      error.code = "BROWSER_ENGINE_UNAVAILABLE";
      throw error;
    }
  });
  const state = await pipeline.start("What is 2 + 2?");
  assert.equal(state.status, "ENGINE_UNAVAILABLE");
  assert.equal(state.deterministicVerdict, "NOT_CHECKED");
  assert.match(state.teaching, /checked nothing/i);
  assert.equal(state.answer.rows[1][1], "Nothing");
});

test("the browser projects the Python start_pipeline envelope without re-routing it", async () => {
  const receipt = {
    schema: "mathcase-rational-equality-v1",
    left: "2",
    right: "2",
    verdict: "ARITHMETIC_TRUE",
    receipt_sha256: "a".repeat(64)
  };
  const pipeline = loadPipeline({
    diagnostics: () => ({ sourceRevision: "test-revision", status: "READY" }),
    startPipeline: async (claim) => ({
      data: {
        pipeline: {
          schema: "mathcase-plain-pipeline-v1",
          pipeline_id: "00000000-0000-0000-0000-000000000001",
          claim,
          status: "NATIVE_CHECKED",
          formalization: {
            problem_category: "arithmetic",
            problem_subcategory: "closed exact arithmetic",
            deterministic_verdict: "DETERMINISTIC_CHECKED_TRUE",
            native_case_id: "rational-arithmetic",
            native_receipt: receipt,
            teaching: "The pinned Python checker evaluated the exact equality.",
            questions: ["Would changing a digit change the receipt?"],
            breakdown: ["A Python receipt was produced."]
          }
        },
        receipt: { receipt_sha256: "b".repeat(64) }
      },
      browser_engine: { source_revision: "test-revision" }
    })
  });
  const state = await pipeline.start("What is 2 + 2?");
  assert.equal(state.status, "NATIVE_CHECKED");
  assert.equal(state.receiptSha256, receipt.receipt_sha256);
  assert.equal(state.nativeReceipt.receipt_sha256, receipt.receipt_sha256);
  assert.equal(state.problemCategory, "arithmetic");
});

test("topic labels remain presentation-only", async () => {
  const pipeline = loadPipeline({
    diagnostics: () => ({ sourceRevision: "test-revision", status: "FAILED" }),
    startPipeline: async () => { throw new Error("unavailable"); }
  });
  assert.equal(pipeline.topicFromClaim("Can this definite integral be evaluated?").problemCategory, "Calculus");
  assert.equal(pipeline.topicFromClaim("What is 2 + 2?").problemCategory, "Arithmetic");
  assert.equal(pipeline.topicFromClaim("What happens here?").problemCategory, "Not classified yet");
});
