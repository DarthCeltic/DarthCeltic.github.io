"use strict";

// The browser uses the same published Python checker as the source/host
// surfaces.  It is lazy: first paint and non-arithmetic review never download
// Pyodide.  The revision is explicit so a new Python release creates a new
// browser-engine fingerprint instead of silently changing old receipts.
window.MathCasePyodide = (() => {
  const PYODIDE_VERSION = "0.26.2";
  const LOAD_TIMEOUT_MS = 30_000;
  const PYODIDE_MODULE_URL = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/pyodide.mjs`;
  const SOURCE_REVISION = "36fe5c418344a94ebd7699d19bd950b5c0bdaecc";
  const SOURCE_ROOT = `https://raw.githubusercontent.com/DarthCeltic/MathCase/${SOURCE_REVISION}`;
  const SOURCE_FILES = [
    ["mathcase/__init__.py", "mathcase/__init__.py"],
    ["mathcase/connect/__init__.py", "mathcase/connect/__init__.py"],
    ["mathcase/connect/projection.py", "mathcase/connect/projection.py"],
    ["mathcase/connect/decimal_arithmetic.py", "mathcase/connect/decimal_arithmetic.py"],
    ["mathcase/connect/decimal_arithmetic_v2.py", "mathcase/connect/decimal_arithmetic_v2.py"]
  ];
  const state = {
    status: "NOT_LOADED",
    pyodideVersion: PYODIDE_VERSION,
    sourceRevision: SOURCE_REVISION,
    sourceFiles: SOURCE_FILES.map(([path]) => path),
    sourceBytes: 0,
    moduleBytes: null,
    loadMs: null,
    firstCheckMs: null,
    error: ""
  };
  let runtimePromise;
  let firstCheck = true;

  async function fetchText(url) {
    const response = await fetch(url, { cache: "force-cache", credentials: "omit" });
    if (!response.ok) throw new Error(`Browser checker source HTTP ${response.status}: ${url}`);
    const text = await response.text();
    return { text, bytes: new TextEncoder().encode(text).byteLength };
  }

  async function load() {
    if (runtimePromise) return runtimePromise;
    const started = performance.now();
    runtimePromise = (async () => {
      state.status = "LOADING";
      let timeoutId;
      try {
        const work = (async () => {
          const [pyodideModule, ...sources] = await Promise.all([
            import(PYODIDE_MODULE_URL),
            ...SOURCE_FILES.map(([, path]) => fetchText(`${SOURCE_ROOT}/${path}`))
          ]);
          const pyodide = await pyodideModule.loadPyodide({
            indexURL: `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`
          });
          for (let index = 0; index < SOURCE_FILES.length; index += 1) {
            const [path] = SOURCE_FILES[index];
            const directory = path.slice(0, path.lastIndexOf("/"));
            pyodide.FS.mkdirTree(`/app/${directory}`);
            pyodide.FS.writeFile(`/app/${path}`, sources[index].text);
          }
          pyodide.runPython("import sys; sys.path.insert(0, '/app')");
          pyodide.runPython("import json; from mathcase.connect.decimal_arithmetic_v2 import check_arithmetic");
          state.sourceBytes = sources.reduce((sum, source) => sum + source.bytes, 0);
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
        state.status = "FAILED";
        state.error = error?.message || String(error);
        runtimePromise = null;
        throw error;
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
      }
    })();
    return runtimePromise;
  }

  async function checkArithmetic(claim) {
    const started = performance.now();
    const pyodide = await load();
    pyodide.globals.set("mathcase_claim", String(claim));
    const serialized = pyodide.runPython(
      "json.dumps(check_arithmetic(mathcase_claim), ensure_ascii=True, sort_keys=True, separators=(',', ':'))"
    );
    const result = JSON.parse(serialized);
    const elapsed = Math.round(performance.now() - started);
    if (firstCheck) {
      state.firstCheckMs = elapsed;
      firstCheck = false;
    }
    return {
      ...result,
      browser_engine: {
        name: "pyodide",
        pyodide_version: PYODIDE_VERSION,
        source_revision: SOURCE_REVISION,
        source_bytes: state.sourceBytes,
        load_ms: state.loadMs,
        check_ms: elapsed
      }
    };
  }

  function diagnostics() {
    return { ...state, moduleUrl: PYODIDE_MODULE_URL };
  }

  return { load, checkArithmetic, diagnostics };
})();
