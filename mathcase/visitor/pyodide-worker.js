"use strict";

// This is the single browser engine bundle verified by pyodide-engine.js.
// Keep the source list and pinned-data boundary explicit: the worker executes
// the same mathcase.connect.pipeline.start_pipeline as source and host.
const PYODIDE_VERSION = "0.26.2";
const PYODIDE_MODULE_URL = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/pyodide.mjs`;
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
let pyodide = null;
let runtime = null;

async function fetchText(url) {
  const response = await fetch(url, { cache: "force-cache", credentials: "omit" });
  if (!response.ok) throw new Error(`Browser engine source HTTP ${response.status}: ${url}`);
  const text = await response.text();
  return { text, bytes: new TextEncoder().encode(text).byteLength };
}

async function loadRuntime(root) {
  if (runtime) return runtime;
  const [pyodideModule, ...files] = await Promise.all([
    import(PYODIDE_MODULE_URL), ...ALL_FILES.map((path) => fetchText(`${root}/${path}`))
  ]);
  pyodide = await pyodideModule.loadPyodide({
    indexURL: `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`
  });
  for (let index = 0; index < files.length; index += 1) {
    const path = ALL_FILES[index];
    pyodide.FS.mkdirTree(`/app/${path.slice(0, path.lastIndexOf("/"))}`);
    pyodide.FS.writeFile(`/app/${path}`, files[index].text);
  }
  pyodide.runPython("import os, sys; os.chdir('/app'); sys.path.insert(0, '/app')");
  pyodide.runPython("import json; from mathcase.connect.pipeline import start_pipeline, continue_pipeline");
  pyodide.runPython("from mathcase.connect.catalog import replay; from mathcase.connect.projection import ConnectRefusal\n" +
    "def replay_saved_receipt(raw):\n" +
    "    try:\n" +
    "        return replay(json.loads(raw))\n" +
    "    except ConnectRefusal as error:\n" +
    "        return error.as_dict()\n" +
    "def continue_saved_pipeline(raw):\n" +
    "    try:\n" +
    "        return continue_pipeline(**json.loads(raw))\n" +
    "    except ConnectRefusal as error:\n" +
    "        return error.as_dict()\n");
  runtime = { sourceBytes: files.reduce((sum, file) => sum + file.bytes, 0), revision: "" };
  return runtime;
}

self.onmessage = async (event) => {
  const message = event.data || {};
  try {
    if (message.type === "load") {
      const loaded = await loadRuntime(String(message.root || ""));
      loaded.revision = String(message.revision || "");
      self.postMessage({ id: message.id, ok: true, result: loaded });
      return;
    }
    if (message.type === "pipeline") {
      if (!runtime || !pyodide) throw new Error("Browser engine is not loaded.");
      pyodide.globals.set("mathcase_claim", String(message.claim || ""));
      const serialized = pyodide.runPython(
        "json.dumps(start_pipeline(mathcase_claim), ensure_ascii=True, sort_keys=True, separators=(',', ':'), default=str)"
      );
      self.postMessage({ id: message.id, ok: true, result: JSON.parse(serialized) });
      return;
    }
    if (message.type === "replay") {
      if (!runtime || !pyodide) throw new Error("Browser engine is not loaded.");
      pyodide.globals.set("mathcase_receipt_json", message.receiptJson);
      const serialized = pyodide.runPython(
        "json.dumps(replay_saved_receipt(mathcase_receipt_json), ensure_ascii=True, sort_keys=True, separators=(',', ':'), default=str)"
      );
      self.postMessage({ id: message.id, ok: true, result: JSON.parse(serialized) });
      return;
    }
    if (message.type === "continue") {
      if (!runtime || !pyodide) throw new Error("Browser engine is not loaded.");
      pyodide.globals.set("mathcase_continue_json", message.payloadJson);
      const serialized = pyodide.runPython(
        "json.dumps(continue_saved_pipeline(mathcase_continue_json), ensure_ascii=True, sort_keys=True, separators=(',', ':'), default=str)"
      );
      self.postMessage({ id: message.id, ok: true, result: JSON.parse(serialized) });
      return;
    }
    throw new Error(`Unsupported browser engine message: ${message.type}`);
  } catch (error) {
    self.postMessage({ id: message.id, ok: false, error: {
      message: error?.message || String(error), code: error?.code || "BROWSER_ENGINE_WORKER_ERROR"
    }});
  }
};
