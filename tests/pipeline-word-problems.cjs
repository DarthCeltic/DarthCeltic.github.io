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

function hostReply(data, status = 200) {
  return async () => ({ ok: status === 200, status, json: async () => ({ jsonrpc: "2.0", id: 1, result: { structuredContent: { data } } }) });
}
const HOST_DATA = {
  schema: "mathcase-plain-question-v1", question: "Is 97 prime?", answer_sentence: "True — 97 is prime",
  how_worked: ["Read the question", "Tested every divisor up to 9"], not_checked: "Checked with exact arithmetic. Not yet proved in Lean.",
  status: "NATIVE_CHECKED", questions: [], receipt: { case_id: "bounded-concrete-math", receipt_sha256: "ab".repeat(32) },
  receipt_sha256: "ab".repeat(32)
};

test("asking the host posts one plain-question call and returns its fields unchanged", async () => {
  const api = loadPipeline({});
  let seen;
  const card = await api.askHost("  Is 97 prime?  ", { fetch: async (url, init) => { seen = { url, init }; return hostReply(HOST_DATA)(); } });
  assert.equal(seen.url, "https://mathcase-mcp.onrender.com/mcp");
  assert.equal(seen.init.method, "POST");
  assert.deepEqual(JSON.parse(seen.init.body).params, { name: "mathcase_plain_question", arguments: { claim: "Is 97 prime?" } });
  assert.equal(card.answerSentence, HOST_DATA.answer_sentence);
  assert.deepEqual(card.howWorked, HOST_DATA.how_worked);
  assert.equal(card.notChecked, HOST_DATA.not_checked);
  assert.deepEqual(JSON.parse(card.receiptText), HOST_DATA.receipt);
  assert.equal(card.receiptFileName, "mathcase-receipt-abababababab.json");
  assert.equal(card.replayCommand, "python scripts/mathcase_case_cli.py replay mathcase-receipt-abababababab.json");
});

test("a host decline shows its sentence with no receipt, file name or replay command", async () => {
  const api = loadPipeline({});
  const decline = { ...HOST_DATA, answer_sentence: "I could not read that as one supported exact arithmetic question, so I did not run a checker.", receipt: null, receipt_sha256: null, status: "DECLINED" };
  const card = await api.askHost("hello", { fetch: hostReply(decline) });
  assert.match(card.answerSentence, /did not run a checker/);
  assert.equal(card.receipt, null);
  assert.equal(card.receiptText, "");
  assert.equal(card.receiptFileName, "");
  assert.equal(card.replayCommand, "");
});

test("host failures are errors with a code, never an invented answer", async () => {
  const api = loadPipeline({});
  const code = async (fetch, question = "Is 97 prime?") => { try { await api.askHost(question, { fetch }); } catch (error) { return error.code; } return "NO_ERROR"; };
  assert.equal(await code(async () => { throw new TypeError("network"); }), "HOST_UNREACHABLE");
  assert.equal(await code(async () => { const e = new Error("aborted"); e.name = "AbortError"; throw e; }), "HOST_TIMEOUT");
  assert.equal(await code(hostReply({}, 503)), "HOST_HTTP_503");
  assert.equal(await code(async () => ({ ok: true, status: 200, json: async () => ({ error: { message: "bad" } }) })), "HOST_REFUSED");
  assert.equal(await code(hostReply({ schema: "something-else", answer_sentence: "x" })), "HOST_REPLY_UNEXPECTED");
  assert.equal(await code(async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError("x"); } })), "HOST_REPLY_UNREADABLE");
  assert.equal(await code(hostReply(HOST_DATA), "   "), "QUESTION_EMPTY");
});

test("the board page allows the host in its policy and the question box names what is sent", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "mathcase", "visitor", "index.html"), "utf8");
  const policy = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  const connect = policy.split(";").map((part) => part.trim()).find((part) => part.startsWith("connect-src"));
  assert.match(connect, /https:\/\/mathcase-mcp\.onrender\.com(\s|$)/);
  assert.doesNotMatch(connect, /\*/);
  assert.match(html, /sends this question to the public MathCase host[^<]*keeps no copy[^<]*Nothing else from this page is sent/);
});
