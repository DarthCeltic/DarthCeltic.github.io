"use strict";

// The board runs the same Python pipeline as source and host inside a worker.
// The worker itself is fetched, hashed, and then executed from a blob so the
// browser never falls back to a JavaScript checker when the pinned engine is
// unavailable.
window.MathCasePyodide = (() => {
  const PYODIDE_VERSION = "0.26.2";
  const LOAD_TIMEOUT_MS = 45_000;
  const SOURCE_REVISION = "0bc8b244030606328a8fdb744dfb2416a4c39627";
  const SOURCE_ROOT = `https://raw.githubusercontent.com/DarthCeltic/MathCase/${SOURCE_REVISION}`;
  const WORKER_URL = new URL("pyodide-worker.js", document.baseURI).href;
  const WORKER_EXPECTED_SHA256 = "2acdf2f0dd6ce12c5949ffc3924129e812d7b69cb3eed8ec12d891d664f29434";
  const SOURCE_FILES = [
    "mathcase/__init__.py", "mathcase/case.py", "mathcase/connect/__init__.py",
    "mathcase/connect/algebra.py", "mathcase/connect/calculus_structured.py",
    "mathcase/connect/calculus.py", "mathcase/connect/catalog.py",
    "mathcase/connect/claim_labels.py", "mathcase/connect/complex_numbers.py",
    "mathcase/connect/concrete_math.py", "mathcase/connect/coverage.py",
    "mathcase/connect/decimal_arithmetic_v2.py", "mathcase/connect/decimal_arithmetic.py",
    "mathcase/connect/exponents_roots.py", "mathcase/connect/finite_claims.py", "mathcase/connect/formal_verifier.py",
    "mathcase/connect/fraction_app.py", "mathcase/connect/fraction_cli.py",
    "mathcase/connect/fraction_receipt.py", "mathcase/connect/fraction_server.py",
    "mathcase/connect/fractions.py", "mathcase/connect/geometry_units.py",
    "mathcase/connect/guided_loop.py", "mathcase/connect/http_diagnostics.py",
    "mathcase/connect/integer_factors.py", "mathcase/connect/integer_parity.py",
    "mathcase/connect/ising_recount.py", "mathcase/connect/kit_order.py",
    "mathcase/connect/lean_revision.py", "mathcase/connect/linear_smt.py",
    "mathcase/connect/linear_systems.py", "mathcase/connect/matrices.py",
    "mathcase/connect/mcp_http.py", "mathcase/connect/mcp_server.py",
    "mathcase/connect/midpoint.py", "mathcase/connect/modular_descent.py",
    "mathcase/connect/number_theory.py", "mathcase/connect/orbital.py",
    "mathcase/connect/pipeline_cli.py", "mathcase/connect/pipeline_store.py",
    "mathcase/connect/pipeline.py", "mathcase/connect/prime_sqrt2.py",
    "mathcase/connect/probability.py", "mathcase/connect/projection.py",
    "mathcase/connect/quadratic_roots.py", "mathcase/connect/ratios_rates.py",
    "mathcase/connect/receipt_adapter.py", "mathcase/connect/receipt_tools.py",
    "mathcase/connect/recorded_lean.py", "mathcase/connect/registered_replay.py",
    "mathcase/connect/registry.py", "mathcase/connect/research_evidence.py",
    "mathcase/connect/sequences_series.py", "mathcase/connect/statistics_probability.py",
    "mathcase/connect/structured_math.py", "mathcase/connect/tool_results.py",
    "mathcase/connect/trigonometry.py"
  ];
  const DATA_FILES = [
    "reproduction/CASE_BRIDGE.json", "reproduction/CASE_REGISTRY.json",
    "config/taste-style-reference-proposal.json"
  ];
  const ALL_FILES = [...SOURCE_FILES, ...DATA_FILES];
  const state = {
    status: "NOT_LOADED", pyodideVersion: PYODIDE_VERSION, sourceRevision: SOURCE_REVISION,
    sourceFiles: ALL_FILES, sourceBytes: 0, downloadedBytes: 0, moduleBytes: null,
    workerBytes: null, workerSha256: WORKER_EXPECTED_SHA256, loadMs: null,
    firstCheckMs: null, error: "", errorCode: "", execution: "web-worker"
  };
  let runtimePromise = null;
  let worker = null;
  let workerBlobUrl = "";
  let workerBytes = 0;
  let nextRequestId = 0;
  let firstCheck = true;
  const pending = new Map();

  function configuredRoot() {
    return typeof window.MATHCASE_BROWSER_SOURCE_ROOT === "string"
      ? window.MATHCASE_BROWSER_SOURCE_ROOT.replace(/\/$/u, "") : SOURCE_ROOT;
  }
  function configuredRevision() {
    return typeof window.MATHCASE_BROWSER_SOURCE_REVISION === "string"
      ? window.MATHCASE_BROWSER_SOURCE_REVISION : SOURCE_REVISION;
  }
  async function digestText(text) {
    const bytes = new TextEncoder().encode(text);
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  async function fetchWorker() {
    const controller = new AbortController();
    let timeoutId;
    const timeout = new Promise((resolve, reject) => {
      timeoutId = setTimeout(() => {
        reject(new Error(`PYODIDE_LOAD_TIMEOUT fetching worker after ${LOAD_TIMEOUT_MS} ms`));
        controller.abort();
      }, LOAD_TIMEOUT_MS);
    });
    try {
      return await Promise.race([timeout, (async () => {
        const response = await fetch(WORKER_URL, {
          cache: "no-cache", credentials: "same-origin", signal: controller.signal
        });
        if (!response.ok) throw new Error(`Browser engine worker HTTP ${response.status}`);
        const text = await response.text();
        const sha256 = await digestText(text);
        if (sha256 !== WORKER_EXPECTED_SHA256) {
          const error = new Error(`Browser engine worker digest ${sha256} did not match the shipped digest.`);
          error.code = "BROWSER_ENGINE_BUNDLE_MISMATCH";
          throw error;
        }
        return { text, bytes: new TextEncoder().encode(text).byteLength, sha256 };
      })()]);
    } finally {
      clearTimeout(timeoutId);
    }
  }
  function failure(error) {
    const message = error?.message || String(error);
    const timeout = /LOAD_TIMEOUT|timed out|timeout/iu.test(message);
    const wrapped = new Error(timeout
      ? `The browser Python engine cold start exceeded ${LOAD_TIMEOUT_MS} ms; MathCase checked nothing.`
      : `The pinned browser Python engine is unavailable; MathCase checked nothing. ${message}`);
    wrapped.code = timeout ? "BROWSER_ENGINE_LOAD_TIMEOUT" : (error?.code || "BROWSER_ENGINE_UNAVAILABLE");
    return wrapped;
  }
  function rejectPending(error) {
    for (const entry of pending.values()) entry.reject(error);
    pending.clear();
  }
  function discardWorker() {
    if (worker) worker.terminate();
    if (workerBlobUrl) URL.revokeObjectURL(workerBlobUrl);
    worker = null;
    workerBlobUrl = "";
  }
  async function ensureWorker() {
    if (worker) return worker;
    const bundle = await fetchWorker();
    workerBytes = bundle.bytes;
    const blob = new Blob([bundle.text], { type: "text/javascript" });
    workerBlobUrl = URL.createObjectURL(blob);
    const candidate = new Worker(workerBlobUrl, { type: "module" });
    candidate.onmessage = (event) => {
      const message = event.data || {};
      const entry = pending.get(message.id);
      if (!entry) return;
      pending.delete(message.id);
      if (message.ok) entry.resolve(message.result);
      else {
        const error = new Error(message.error?.message || "The browser engine worker failed.");
        error.code = message.error?.code || "BROWSER_ENGINE_WORKER_ERROR";
        entry.reject(error);
      }
    };
    candidate.onerror = (event) => {
      const error = new Error(event.message || "The browser engine worker failed to start.");
      error.code = "BROWSER_ENGINE_WORKER_ERROR";
      rejectPending(error);
      discardWorker();
    };
    worker = candidate;
    return candidate;
  }
  async function request(type, payload = {}) {
    const started = performance.now();
    const candidate = await ensureWorker();
    const remaining = type === "load"
      ? Math.max(0, LOAD_TIMEOUT_MS - (performance.now() - started)) : LOAD_TIMEOUT_MS;
    return new Promise((resolve, reject) => {
      const id = ++nextRequestId;
      const timeoutId = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`PYODIDE_LOAD_TIMEOUT after ${LOAD_TIMEOUT_MS} ms`));
      }, remaining);
      pending.set(id, {
        resolve: (result) => { clearTimeout(timeoutId); resolve(result); },
        reject: (error) => { clearTimeout(timeoutId); reject(error); }
      });
      candidate.postMessage({ id, type, ...payload });
    });
  }
  function resetAfterFailure() {
    rejectPending(new Error("Browser engine retry started."));
    discardWorker();
    state.status = "NOT_LOADED";
    state.error = "";
    state.errorCode = "";
    state.sourceBytes = 0;
    state.downloadedBytes = 0;
    state.loadMs = null;
    state.firstCheckMs = null;
    firstCheck = true;
  }
  async function load() {
    if (runtimePromise) return runtimePromise;
    if (state.status === "FAILED") resetAfterFailure();
    const started = performance.now();
    runtimePromise = (async () => {
      state.status = "LOADING";
      try {
        const result = await request("load", { root: configuredRoot(), revision: configuredRevision() });
        state.loadMs = Math.round(performance.now() - started);
        state.sourceBytes = result.sourceBytes;
        state.downloadedBytes = result.sourceBytes + workerBytes;
        state.workerBytes = workerBytes;
        state.status = "READY";
        return worker;
      } catch (error) {
        const wrapped = failure(error);
        state.status = "FAILED";
        state.error = wrapped.message;
        state.errorCode = wrapped.code;
        runtimePromise = null;
        discardWorker();
        throw wrapped;
      }
    })();
    return runtimePromise;
  }
  async function startPipeline(claim) {
    const started = performance.now();
    await load();
    try {
      const result = await request("pipeline", { claim: String(claim) });
      const elapsed = Math.round(performance.now() - started);
      if (firstCheck) { state.firstCheckMs = elapsed; firstCheck = false; }
      return { ...result, browser_engine: {
        name: "pyodide", execution: "web-worker", status: state.status,
        pyodide_version: PYODIDE_VERSION, source_revision: configuredRevision(),
        source_files: state.sourceFiles, source_bytes: state.sourceBytes,
        downloaded_bytes: state.downloadedBytes, worker_sha256: WORKER_EXPECTED_SHA256,
        load_ms: state.loadMs, check_ms: elapsed
      }};
    } catch (error) {
      const wrapped = failure(error);
      state.status = "FAILED";
      state.error = wrapped.message;
      state.errorCode = wrapped.code;
      runtimePromise = null;
      discardWorker();
      throw wrapped;
    }
  }
  function diagnostics() {
    return { ...state, sourceRevision: configuredRevision(), sourceRoot: configuredRoot(),
      workerUrl: WORKER_URL, sourceFileCount: SOURCE_FILES.length, dataFileCount: DATA_FILES.length };
  }
  async function replayReceipt(receipt) {
    if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)) {
      return { refused: true, code: "REPLAY_INVALID", why: "Supply a receipt object." };
    }
    const receiptJson = JSON.stringify(receipt);
    if (new TextEncoder().encode(receiptJson).byteLength > 262144) {
      return { refused: true, code: "REPLAY_TOO_LARGE", why: "Browser receipt replay is limited to 256 KiB." };
    }
    await load();
    // A normal verifier refusal is data, not a failed engine load.
    return request("replay", { receiptJson });
  }
  async function continuePipeline(payload) {
    // These actions continue the same source-owned checkpoint; no browser mathematics.
    if (!["request_explanation", "clarify_claim", "accept_formalization"].includes(payload?.action)) throw new Error("This browser action is not supported.");
    const payloadJson = JSON.stringify(payload);
    if (new TextEncoder().encode(payloadJson).byteLength > 131072) throw new Error("This saved explanation exceeds the browser's 128 KiB limit.");
    await load();
    return request("continue", { payloadJson });
  }
  return { load, startPipeline, continuePipeline, replayReceipt, diagnostics };
})();
