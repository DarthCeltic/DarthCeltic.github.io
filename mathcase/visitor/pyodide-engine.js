"use strict";

// One browser engine for the board. The source and host both execute
// mathcase.connect.pipeline.start_pipeline; the browser has no JS checker
// fallback. If the pinned Python bundle cannot load, no claim is checked.
window.MathCasePyodide = (() => {
  const PYODIDE_VERSION = "0.26.2";
  const LOAD_TIMEOUT_MS = 45_000;
  const SOURCE_REVISION = "f71be4bcf1a2849d701e5b9f4ccbcb1e386c1f76";
  const SOURCE_ROOT = `https://raw.githubusercontent.com/DarthCeltic/MathCase/${SOURCE_REVISION}`;
  const PYODIDE_MODULE_URL = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/pyodide.mjs`;
  // Transitive Python modules imported by the scoreboard catalog/pipeline.
  const SOURCE_FILES = [
    "mathcase/__init__.py", "mathcase/case.py", "mathcase/connect/__init__.py",
    "mathcase/connect/catalog.py", "mathcase/connect/claim_labels.py", "mathcase/connect/calculus.py",
    "mathcase/connect/concrete_math.py", "mathcase/connect/decimal_arithmetic.py",
    "mathcase/connect/decimal_arithmetic_v2.py", "mathcase/connect/fractions.py",
    "mathcase/connect/integer_factors.py", "mathcase/connect/integer_parity.py",
    "mathcase/connect/ising_recount.py", "mathcase/connect/kit_order.py",
    "mathcase/connect/midpoint.py", "mathcase/connect/modular_descent.py",
    "mathcase/connect/orbital.py", "mathcase/connect/pipeline.py",
    "mathcase/connect/pipeline_store.py", "mathcase/connect/prime_sqrt2.py",
    "mathcase/connect/probability.py", "mathcase/connect/projection.py",
    "mathcase/connect/quadratic_roots.py", "mathcase/connect/receipt_adapter.py",
    "mathcase/connect/receipt_tools.py", "mathcase/connect/recorded_lean.py",
    "mathcase/connect/registered_replay.py", "mathcase/connect/registry.py",
    "mathcase/connect/research_evidence.py"
  ];
  const DATA_FILES = ["reproduction/CASE_BRIDGE.json", "reproduction/CASE_REGISTRY.json"];
  const ALL_FILES = [...SOURCE_FILES, ...DATA_FILES];
  const state = {
    status: "NOT_LOADED", pyodideVersion: PYODIDE_VERSION, sourceRevision: SOURCE_REVISION,
    sourceFiles: ALL_FILES, sourceBytes: 0, downloadedBytes: 0, moduleBytes: null,
    loadMs: null, firstCheckMs: null, error: "", errorCode: ""
  };
  let runtimePromise = null;
  let firstCheck = true;

  function configuredRoot() {
    return typeof window.MATHCASE_BROWSER_SOURCE_ROOT === "string"
      ? window.MATHCASE_BROWSER_SOURCE_ROOT.replace(/\/$/u, "") : SOURCE_ROOT;
  }
  function configuredRevision() {
    return typeof window.MATHCASE_BROWSER_SOURCE_REVISION === "string"
      ? window.MATHCASE_BROWSER_SOURCE_REVISION : SOURCE_REVISION;
  }
  async function fetchText(url) {
    const response = await fetch(url, { cache: "force-cache", credentials: "omit" });
    if (!response.ok) throw new Error(`Browser engine source HTTP ${response.status}: ${url}`);
    const text = await response.text();
    return { text, bytes: new TextEncoder().encode(text).byteLength };
  }
  function failure(error) {
    const message = error?.message || String(error);
    const timeout = /LOAD_TIMEOUT|timed out|timeout/iu.test(message);
    const wrapped = new Error(timeout
      ? `The browser Python engine cold start exceeded ${LOAD_TIMEOUT_MS} ms; MathCase checked nothing.`
      : `The pinned browser Python engine is unavailable; MathCase checked nothing. ${message}`);
    wrapped.code = timeout ? "BROWSER_ENGINE_LOAD_TIMEOUT" : "BROWSER_ENGINE_UNAVAILABLE";
    return wrapped;
  }
  async function load() {
    if (runtimePromise) return runtimePromise;
    if (state.status === "FAILED") {
      // A failed fetch/import is recoverable (for example after a transient
      // network or CDN failure).  Keep the failed diagnostics visible until
      // the next attempt, but do not require a full page reload.
      state.status = "NOT_LOADED";
      state.error = "";
      state.errorCode = "";
      state.sourceBytes = 0;
      state.downloadedBytes = 0;
      state.loadMs = null;
      state.firstCheckMs = null;
      firstCheck = true;
    }
    const started = performance.now();
    runtimePromise = (async () => {
      state.status = "LOADING";
      let timeoutId;
      try {
        const root = configuredRoot();
        const work = (async () => {
          const [pyodideModule, ...files] = await Promise.all([
            import(PYODIDE_MODULE_URL), ...ALL_FILES.map((path) => fetchText(`${root}/${path}`))
          ]);
          const pyodide = await pyodideModule.loadPyodide({
            indexURL: `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`
          });
          for (let index = 0; index < files.length; index += 1) {
            const path = ALL_FILES[index];
            pyodide.FS.mkdirTree(`/app/${path.slice(0, path.lastIndexOf("/"))}`);
            pyodide.FS.writeFile(`/app/${path}`, files[index].text);
          }
          pyodide.runPython("import os, sys; os.chdir('/app'); sys.path.insert(0, '/app')");
          pyodide.runPython("import json; from mathcase.connect.pipeline import start_pipeline");
          state.sourceBytes = files.reduce((sum, file) => sum + file.bytes, 0);
          state.downloadedBytes = state.sourceBytes;
          return pyodide;
        })();
        const timeout = new Promise((_, reject) => {
          timeoutId = setTimeout(() => reject(new Error(`PYODIDE_LOAD_TIMEOUT after ${LOAD_TIMEOUT_MS} ms`)), LOAD_TIMEOUT_MS);
        });
        const pyodide = await Promise.race([work, timeout]);
        state.loadMs = Math.round(performance.now() - started);
        state.status = "READY";
        return pyodide;
      } catch (error) {
        const wrapped = failure(error);
        state.status = "FAILED"; state.error = wrapped.message; state.errorCode = wrapped.code;
        runtimePromise = null;
        throw wrapped;
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
      }
    })();
    return runtimePromise;
  }
  async function startPipeline(claim) {
    const started = performance.now();
    const pyodide = await load();
    pyodide.globals.set("mathcase_claim", String(claim));
    const serialized = pyodide.runPython(
      "json.dumps(start_pipeline(mathcase_claim), ensure_ascii=True, sort_keys=True, separators=(',', ':'), default=str)"
    );
    const result = JSON.parse(serialized);
    const elapsed = Math.round(performance.now() - started);
    if (firstCheck) { state.firstCheckMs = elapsed; firstCheck = false; }
    return { ...result, browser_engine: {
      name: "pyodide", status: state.status, pyodide_version: PYODIDE_VERSION, source_revision: configuredRevision(),
      source_files: state.sourceFiles, source_bytes: state.sourceBytes, downloaded_bytes: state.downloadedBytes,
      load_ms: state.loadMs, check_ms: elapsed
    }};
  }
  function diagnostics() {
    return { ...state, sourceRevision: configuredRevision(), sourceRoot: configuredRoot(),
      moduleUrl: PYODIDE_MODULE_URL, sourceFileCount: SOURCE_FILES.length, dataFileCount: DATA_FILES.length };
  }
  return { load, startPipeline, diagnostics };
})();
