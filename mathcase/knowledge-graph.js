(function () {
  "use strict";

  const core = window.MathCaseKnowledgeGraphCore;
  const rawRoot = `https://raw.githubusercontent.com/DarthCeltic/MathCase/${core.PIN.commit}/reproduction/m15-m20-r2/evidence/knowledge-graph/public-slice-v1`;
  const expected = {
    "manifest.json": { bytes: 804 },
    "manifest.sha256": { bytes: 80 },
    "index.jsonl": { bytes: 634340 },
    "records.jsonl": { bytes: 7438296 },
    "records.sha256": { bytes: 80 }
  };
  const loadButton = document.getElementById("load-graph");
  const exampleButton = document.getElementById("open-example");
  const exportButton = document.getElementById("download-graph");
  const search = document.getElementById("graph-search");
  const status = document.getElementById("graph-status");
  const count = document.getElementById("graph-count");
  const resultsNode = document.getElementById("graph-results");
  const detail = document.getElementById("graph-detail");
  const connections = document.getElementById("graph-connections");
  const connectionsSummary = document.getElementById("graph-connections-summary");
  const connectionsList = document.getElementById("graph-connections-list");
  const snapshotCommit = document.getElementById("snapshot-commit");
  const replayPackageLink = document.getElementById("replay-package-link");
  snapshotCommit.textContent = core.PIN.commit;
  replayPackageLink.href = `https://github.com/DarthCeltic/MathCase/tree/${core.PIN.commit}/reproduction/m15-m20-r2`;
  let records = [];
  let selected = null;
  let detailGeneration = 0;
  let exportFiles = null;

  function setStatus(message, error = false) {
    status.textContent = message;
    status.classList.toggle("error", error);
  }

  async function sha256(bytes) {
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(hash), (value) => value.toString(16).padStart(2, "0")).join("");
  }

  async function fetchPinned(name) {
    const pin = expected[name];
    if (!pin) throw new Error(`The requested proof file was not in the recorded file list.`);
    const response = await fetch(`${rawRoot}/${name}`, { mode: "cors", credentials: "omit", cache: "force-cache", referrerPolicy: "no-referrer" });
    if (!response.ok) throw new Error(`The recorded ${name} file could not be reached (HTTP ${response.status}).`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength !== pin.bytes) throw new Error(`The recorded ${name} file had an unexpected size.`);
    return bytes;
  }

  function decodeSidecar(bytes, name) {
    try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
    catch { throw new Error(`The committed ${name} checksum file was not valid UTF-8.`); }
  }

  function parseJSON(bytes, name) {
    try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
    catch { throw new Error(`The recorded ${name} file was not valid UTF-8 JSON.`); }
  }

  function parseJSONL(bytes, name) {
    try {
      const source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      return source.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
    } catch { throw new Error(`The recorded ${name} file contained an unreadable record.`); }
  }

  function addText(parent, tag, value) {
    const node = document.createElement(tag);
    node.textContent = String(value ?? "not recorded");
    parent.append(node);
    return node;
  }

  function addDetailRow(dl, label, value) {
    const row = document.createElement("div");
    addText(row, "dt", label);
    const dd = document.createElement("dd");
    dd.textContent = Array.isArray(value) ? value.join(", ") : String(value ?? "not recorded");
    row.append(dd);
    dl.append(row);
  }

  async function showRecord(record) {
    const generation = ++detailGeneration;
    detail.replaceChildren();
    detail.hidden = true;
    setStatus("Checking this theorem’s exact statement digest…");
    const digest = await sha256(new TextEncoder().encode(record.lean_statement_exact));
    if (generation !== detailGeneration) return;
    if (digest !== record.statement_sha256) {
      setStatus("This row’s statement did not match its digest, so it is hidden. Reload the recorded data later.", true);
      return;
    }
    selected = record.case_id;
    renderResults();
    const parsed = core.parseCollatzStatement(record.lean_statement_exact);
    addText(detail, "h3", parsed ? `${parsed.startText} → ${parsed.endText}` : "Saved theorem details");
    addText(detail, "p", parsed.plainText);
    addText(detail, "h4", "What Lean checked");
    addText(detail, "p", "This exact statement passed an individual module check in the recorded check.");
    const dl = document.createElement("dl");
    addDetailRow(dl, "Axiom report", record.axioms);
    addDetailRow(dl, "sorryAx reported", record.sorryAx);
    addDetailRow(dl, "Individual review", "This row has not been individually reviewed for English-to-Lean wording.");
    addDetailRow(dl, "Novelty", "Not assessed");
    addDetailRow(dl, "What this row proves", record.claim_limit);
    addDetailRow(dl, "Imports", record.dependencies?.imports);
    addDetailRow(dl, "Local declarations referenced", record.dependencies?.module_local_declarations_referenced);
    addDetailRow(dl, "Dependency limit", record.dependencies?.scope_note);
    addDetailRow(dl, "Statement SHA-256", record.statement_sha256);
    addDetailRow(dl, "Source SHA-256", record.source.sha256);
    addDetailRow(dl, "Receipt file SHA-256", record.receipt.file_sha256);
    addDetailRow(dl, "Receipt row SHA-256", record.receipt.row_sha256);
    detail.append(dl);
    const exact = document.createElement("details");
    const summary = addText(exact, "summary", "Show the exact Lean statement");
    summary.className = "detail-summary";
    addText(exact, "pre", record.lean_statement_exact);
    detail.append(exact);
    const technical = document.createElement("details");
    addText(technical, "summary", "Show the internal record ID");
    addText(technical, "p", record.case_id);
    detail.append(technical);
    const links = document.createElement("p");
    links.className = "library-links";
    for (const [label, href] of [
      ["Open the exact Lean source", core.githubFileUrl(record.source.package_path, record.source.declaration_line)],
      ["Open the matching replay receipt row", core.githubFileUrl(record.receipt.package_path, record.receipt.line)]
    ]) {
      const link = document.createElement("a");
      link.href = href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = label;
      links.append(link);
    }
    detail.append(links);
    const related = document.createElement("details");
    related.className = "related-records";
    addText(related, "summary", "Show explicitly related records");
    addText(related, "p", "These rows share a recorded source file or import with this row. That is a metadata link, not a claim that the proofs are equivalent or reusable.");
    const relatedList = document.createElement("ul");
    for (const item of core.relatedRecords(records, record)) {
      const li = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "related-record";
      button.textContent = item.record.case_id;
      button.addEventListener("click", () => { showRecord(item.record).catch((error) => setStatus(error.message, true)); });
      li.append(button);
      const reason = item.sameSource ? "same source file" : `shared import: ${item.sharedImports.join(", ")}`;
      li.append(document.createTextNode(` (${reason})`));
      relatedList.append(li);
    }
    if (!relatedList.children.length) addText(related, "p", "No other row shares an explicit source or import link.");
    else related.append(relatedList);
    detail.append(related);
    detail.hidden = false;
    setStatus("The exact statement matches the recorded saved record.");
  }

  function renderResults() {
    const query = search.value;
    const matches = records.filter((record) => core.matchesSearch(record, query));
    if (selected && !core.selectionVisibleInResults(matches, selected)) {
      selected = null;
      detailGeneration += 1;
      detail.replaceChildren();
      detail.hidden = true;
      setStatus(matches.length === 0
        ? "No statement is selected. Try a theorem name or a number from its formula."
        : "Search changed. Choose one of the matching statements to see its source and receipt.");
    }
    const visible = matches.slice(0, 30);
    resultsNode.replaceChildren();
    for (const record of visible) {
      const parsed = core.parseCollatzStatement(record.lean_statement_exact);
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "library-result";
      button.setAttribute("aria-pressed", record.case_id === selected ? "true" : "false");
      addText(button, "strong", parsed ? `Starting numbers ${parsed.startText}` : "Saved theorem");
      addText(button, "span", parsed?.plainText || "Open this saved formal statement.");
      button.addEventListener("click", () => { showRecord(record).catch((error) => setStatus(error.message, true)); });
      item.append(button);
      resultsNode.append(item);
    }
    count.textContent = matches.length === 0
      ? "No text matched. Try a theorem name or one of the numbers in a formula."
      : `Showing ${visible.length} of ${matches.length} matching saved statements${matches.length > visible.length ? ". Add more words to narrow the list." : "."}`;
  }

  function renderConnections() {
    const summary = core.summarizeConnections(records);
    if (!summary) return;
    connectionsSummary.textContent = `${summary.recordCount.toLocaleString("en-US")} records come from ${summary.uniqueSourceFiles.toLocaleString("en-US")} source files. The shared imports and local names below are recorded links, not inferred mathematics.`;
    connectionsList.replaceChildren();
    for (const item of summary.sourceFiles.slice(0, 5)) {
      const li = document.createElement("li");
      li.textContent = `${item.count.toLocaleString("en-US")} records share ${item.name}`;
      connectionsList.append(li);
    }
    for (const item of summary.imports.slice(0, 3)) {
      const li = document.createElement("li");
      li.textContent = `${item.count.toLocaleString("en-US")} records list the import ${item.name}`;
      connectionsList.append(li);
    }
    connections.hidden = false;
  }

  async function loadGraph() {
    exportFiles = null;
    exportButton.disabled = true;
    loadButton.disabled = true;
    loadButton.setAttribute("aria-busy", "true");
    setStatus("Fetching and checking the recorded public proof files…");
    try {
      const [manifestBytes, manifestSidecarBytes, indexBytes, recordBytes, recordsSidecarBytes] = await Promise.all([
        fetchPinned("manifest.json"), fetchPinned("manifest.sha256"), fetchPinned("index.jsonl"),
        fetchPinned("records.jsonl"), fetchPinned("records.sha256")
      ]);
      const manifestSidecar = decodeSidecar(manifestSidecarBytes, "manifest.json");
      const recordsSidecar = decodeSidecar(recordsSidecarBytes, "records.jsonl");
      const actualHashes = {
        manifest: await sha256(manifestBytes),
        index: await sha256(indexBytes),
        records: await sha256(recordBytes)
      };
      const manifest = parseJSON(manifestBytes, "manifest.json");
      core.verifySnapshotHashes(manifestSidecar, recordsSidecar, manifest, actualHashes);
      const index = parseJSONL(indexBytes, "index.jsonl");
      records = parseJSONL(recordBytes, "records.jsonl");
      core.validateGraph(manifest, index, records, actualHashes);
      exportFiles = { manifestBytes, indexBytes, recordBytes, manifestSidecar, recordsSidecar };
      exportButton.disabled = false;
      search.disabled = false;
      exampleButton.disabled = false;
      loadButton.textContent = "Proof records loaded and checked";
      search.value = "32768k+127";
      search.focus();
      renderResults();
      renderConnections();
      setStatus("4,262 records loaded. The browser checked the two committed SHA-256 files, the index hash recorded in the manifest, review labels, and statement formats.");
    } catch (error) {
      records = [];
      loadButton.disabled = false;
      loadButton.removeAttribute("aria-busy");
      setStatus(`${error.message} This is a data-connection or integrity problem, not a failed Lean proof.`, true);
    }
  }

  loadButton.addEventListener("click", () => { loadGraph().catch((error) => setStatus(error.message, true)); });
  exportButton.addEventListener("click", async () => {
    if (!exportFiles) { setStatus("Load and verify the public records before exporting.", true); return; }
    exportButton.disabled = true;
    setStatus("Checking every recorded statement before preparing the public graph…");
    try {
      const files = exportFiles;
      const graph = await core.exportNodeLink(files, sha256);
      if (files !== exportFiles) throw new Error("The public snapshot changed while preparing the download. Try again.");
      const blob = new Blob([JSON.stringify(graph, null, 2) + "\n"], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob), link = document.createElement("a");
      link.href = url;
      link.download = "mathcase-public-graph.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus("Public graph download requested: 4,262 records and recorded source/receipt links. No new proof, individual review, novelty or reuse certification was performed.");
    } catch (error) {
      setStatus(`${error.message} No graph was downloaded.`, true);
    } finally {
      exportButton.disabled = !exportFiles;
    }
  });
  exampleButton.addEventListener("click", () => {
    const sample = records.find((record) => {
      const parsed = core.parseCollatzStatement(record.lean_statement_exact);
      return parsed?.startSlope === "32768" && parsed?.startOffset === "127";
    });
    if (sample) showRecord(sample).catch((error) => setStatus(error.message, true));
    else setStatus("The example statement was not in the verified snapshot.", true);
  });
  search.addEventListener("input", renderResults);
})();
