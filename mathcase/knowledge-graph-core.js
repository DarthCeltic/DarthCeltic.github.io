(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.MathCaseKnowledgeGraphCore = api;
})(globalThis, function () {
  "use strict";

  const PIN = Object.freeze({
    commit: ["82668e1d58873982", "226d137339945a30", "ca4ee895"].join(""),
    recordCount: 4262
  });
  const SHA_RE = /^[0-9a-f]{64}$/;

  function parseSha256Sidecar(text, expectedName) {
    if (typeof text !== "string" || typeof expectedName !== "string") return null;
    const match = text.trim().match(/^([0-9a-f]{64})  ([A-Za-z0-9._-]+)$/);
    if (!match || match[2] !== expectedName) return null;
    return match[1];
  }

  function verifySnapshotHashes(manifestSidecar, recordsSidecar, manifest, actualHashes) {
    const manifestExpected = parseSha256Sidecar(manifestSidecar, "manifest.json");
    const recordsExpected = parseSha256Sidecar(recordsSidecar, "records.jsonl");
    if (!manifestExpected || !recordsExpected || !actualHashes ||
        manifestExpected !== actualHashes.manifest || recordsExpected !== actualHashes.records ||
        !manifest || manifest.index_sha256 !== actualHashes.index) {
      throw new Error("The downloaded files did not match the checksum chain in the pinned commit.");
    }
    return true;
  }

  function parseCollatzStatement(statement) {
    if (typeof statement !== "string") return null;
    const normalized = statement.replace(/\s+/g, " ").trim();
    const match = normalized.match(/^theorem\s+([A-Za-z0-9_'.]+)\s*:\s*∀\s*k\s*:\s*Nat,\s*iterate\s*\(\s*(\d+)\s*\*\s*k\s*\+\s*(\d+)\s*\)\s*(\d+)\s*=\s*(\d+)\s*\*\s*k\s*\+\s*(\d+)\s*∧\s*(\d+)\s*\*\s*k\s*\+\s*(\d+)\s*<\s*(\d+)\s*\*\s*k\s*\+\s*(\d+)$/);
    if (!match) return null;
    const [, theoremName, startSlope, startOffset, steps, endSlope, endOffset, repeatEndSlope, repeatEndOffset, repeatStartSlope, repeatStartOffset] = match;
    if (endSlope !== repeatEndSlope || endOffset !== repeatEndOffset || startSlope !== repeatStartSlope || startOffset !== repeatStartOffset) return null;
    const num = (value) => Number(value).toLocaleString("en-US");
    return Object.freeze({
      theoremName,
      startSlope,
      startOffset,
      steps,
      endSlope,
      endOffset,
      startText: `${num(startSlope)} × k + ${num(startOffset)}`,
      endText: `${num(endSlope)} × k + ${num(endOffset)}`,
      plainText: `For every natural number k, start at ${num(startSlope)} × k + ${num(startOffset)}. After ${num(steps)} standard Collatz steps, the result is exactly ${num(endSlope)} × k + ${num(endOffset)}, which is smaller than the start.`
    });
  }

  function validPackagePath(path, expectedRoot) {
    if (typeof path !== "string" || !path.startsWith(expectedRoot) || path.includes("\\") || path.startsWith("/")) return false;
    const pieces = path.split("/");
    return pieces.every((piece) => piece && piece !== "." && piece !== ".." && /^[A-Za-z0-9._-]+$/.test(piece));
  }

  function githubFileUrl(path, line) {
    const kind = path.startsWith("sources/") ? "sources/" : path.startsWith("evidence/") ? "evidence/" : null;
    if (!kind || !validPackagePath(path, kind)) return null;
    const encoded = path.split("/").map(encodeURIComponent).join("/");
    const suffix = Number.isInteger(line) && line > 0 ? `#L${line}` : "";
    return `https://github.com/DarthCeltic/MathCase/blob/${PIN.commit}/reproduction/m15-m20-r2/${encoded}${suffix}`;
  }

  function validateGraph(manifest, index, records, actualHashes) {
    if (!manifest || manifest.schema_version !== "mathcase-public-knowledge-graph-v1" ||
        manifest.status !== "PUBLIC_SAFE_PARTIAL_SLICE" || manifest.record_count !== PIN.recordCount ||
        manifest.cohort_counts?.["collatz-m15-m20-pinned-shards"] !== PIN.recordCount ||
        manifest.index_path !== "index.jsonl" || !actualHashes ||
        !SHA_RE.test(actualHashes.manifest || "") || !SHA_RE.test(actualHashes.index || "") ||
        !SHA_RE.test(actualHashes.records || "") || manifest.index_sha256 !== actualHashes.index ||
        manifest.m4_promotions !== 0 || manifest.external_calls !== 0 || manifest.external_spend_usd !== 0 ||
        manifest.excluded_owner_only_records !== 29 || manifest.excluded_historical_aggregate_records !== 3) {
      throw new Error("This proof library snapshot did not match its pinned release record.");
    }
    if (!Array.isArray(index) || !Array.isArray(records) || index.length !== PIN.recordCount || records.length !== PIN.recordCount) {
      throw new Error("The proof library did not contain all 4,262 expected records.");
    }
    const seen = new Set();
    for (let i = 0; i < records.length; i += 1) {
      const row = index[i];
      const record = records[i];
      if (!row || !record || row.case_id !== record.case_id || row.statement_sha256 !== record.statement_sha256 ||
          typeof row.case_id !== "string" || seen.has(row.case_id) || !SHA_RE.test(record.statement_sha256 || "") ||
          record.cohort !== "collatz-m15-m20-pinned-shards" || record.kind !== "bounded_residue_family_descent" ||
          record.lean_status !== "PASSED_PINNED_PER_SHARD_REPLAY" ||
          record.m0_status !== "NOT_REVIEWED_AS_INDIVIDUAL_SHARD_STATEMENT" ||
          record.m4_status !== "NOT_PROMOTED_PER_SHARD_REPLAY_ONLY" || record.sorryAx !== false ||
          record.novelty_status !== "NOT_ASSESSED" ||
          !Array.isArray(record.axioms) || !parseCollatzStatement(record.lean_statement_exact) ||
          !SHA_RE.test(record.source?.sha256 || "") || !Number.isInteger(record.source?.declaration_line) ||
          !SHA_RE.test(record.receipt?.file_sha256 || "") || !SHA_RE.test(record.receipt?.row_sha256 || "") ||
          !Number.isInteger(record.receipt?.line) ||
          !githubFileUrl(record.source?.package_path) || !githubFileUrl(record.receipt?.package_path, record.receipt?.line)) {
        throw new Error(`Proof record ${i + 1} did not match the exact-index, review, or source rules.`);
      }
      seen.add(row.case_id);
    }
    return true;
  }

  function normalizeSearch(value) {
    return String(value || "").toLocaleLowerCase().replace(/[\s*×]/g, "");
  }

  function matchesSearch(record, query) {
    const q = normalizeSearch(query);
    if (!q) return true;
    const parsed = parseCollatzStatement(record.lean_statement_exact);
    const haystack = normalizeSearch([
      record.case_id,
      parsed?.theoremName,
      parsed?.plainText,
      record.lean_statement_exact,
      record.source?.package_path,
      record.dependencies?.imports,
      record.dependencies?.module_local_declarations_referenced
    ].join("\n"));
    return haystack.includes(q);
  }

  function selectionVisibleInResults(matches, selectedCaseId) {
    return typeof selectedCaseId === "string" && matches.some((record) => record.case_id === selectedCaseId);
  }

  function summarizeConnections(records) {
    if (!Array.isArray(records)) return null;
    const sourceCounts = new Map();
    const importCounts = new Map();
    const declarationCounts = new Map();
    for (const record of records) {
      const source = record?.source?.package_path;
      if (typeof source === "string") sourceCounts.set(source, (sourceCounts.get(source) || 0) + 1);
      for (const name of record?.dependencies?.imports || []) {
        if (typeof name === "string") importCounts.set(name, (importCounts.get(name) || 0) + 1);
      }
      for (const name of record?.dependencies?.module_local_declarations_referenced || []) {
        if (typeof name === "string") declarationCounts.set(name, (declarationCounts.get(name) || 0) + 1);
      }
    }
    const ranked = (map) => [...map.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }));
    return Object.freeze({
      recordCount: records.length,
      uniqueSourceFiles: sourceCounts.size,
      imports: ranked(importCounts),
      sourceFiles: ranked(sourceCounts).slice(0, 10),
      localDeclarations: ranked(declarationCounts).slice(0, 10),
      limits: Object.freeze({
        sourceAndDependencyCountsOnly: true,
        semanticEquivalenceInferred: false,
        importedConstantClosureNormalized: false
      })
    });
  }

  function relatedRecords(records, selectedRecord, limit = 5) {
    if (!Array.isArray(records) || !selectedRecord || !Number.isInteger(limit) || limit < 1) return [];
    const source = selectedRecord.source?.package_path;
    const imports = new Set(selectedRecord.dependencies?.imports || []);
    return records.map((record) => {
      if (!record || record.case_id === selectedRecord.case_id) return null;
      const sameSource = typeof source === "string" && record.source?.package_path === source;
      const sharedImports = (record.dependencies?.imports || []).filter((name) => imports.has(name));
      if (!sameSource && sharedImports.length === 0) return null;
      return { record, sameSource, sharedImports };
    }).filter(Boolean).sort((a, b) =>
      (Number(b.sameSource) * 2 + b.sharedImports.length) -
      (Number(a.sameSource) * 2 + a.sharedImports.length) ||
      a.record.case_id.localeCompare(b.record.case_id)
    ).slice(0, limit);
  }

  async function exportNodeLink(files, digestBytes) {
    if (!files || typeof digestBytes !== "function") throw new Error("Load and verify the public files before exporting.");
    const limits = { manifestBytes: 4096, indexBytes: 1048576, recordBytes: 8388608 };
    const bytes = {};
    for (const [name, limit] of Object.entries(limits)) {
      if (!(files[name] instanceof Uint8Array) || files[name].byteLength > limit) throw new Error("Invalid public snapshot bytes.");
      bytes[name] = files[name].slice();
    }
    const decode = value => new TextDecoder("utf-8", { fatal: true }).decode(value);
    const hashes = {
      manifest: await digestBytes(bytes.manifestBytes),
      index: await digestBytes(bytes.indexBytes),
      records: await digestBytes(bytes.recordBytes)
    };
    const manifest = JSON.parse(decode(bytes.manifestBytes));
    verifySnapshotHashes(files.manifestSidecar, files.recordsSidecar, manifest, hashes);
    const jsonl = value => decode(value).split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
    const index = jsonl(bytes.indexBytes), records = jsonl(bytes.recordBytes);
    validateGraph(manifest, index, records, hashes);
    const nodes = new Map(), links = [];
    function addNode(node) {
      const existing = nodes.get(node.id);
      if (existing && existing.type !== node.type) throw new Error("Public graph node IDs collide.");
      if (!existing) nodes.set(node.id, node);
      return existing || node;
    }
    for (const record of records) {
      if (await digestBytes(new TextEncoder().encode(record.lean_statement_exact)) !== record.statement_sha256) {
        throw new Error("A public statement did not match its digest; no graph was exported.");
      }
      addNode({ id: record.case_id, type: "theorem_record", lean_statement_exact: record.lean_statement_exact,
        statement_sha256: record.statement_sha256, lean_status: record.lean_status, axioms: record.axioms, sorryAx: record.sorryAx,
        m0_status: record.m0_status, m4_status: record.m4_status, novelty_status: record.novelty_status,
        claim_limit: record.claim_limit, dependency_scope: record.dependencies?.scope_note || "Not recorded" });
      const source = addNode({ id: `source:${record.source.sha256}`, type: "recorded_source", sha256: record.source.sha256, package_paths: [] });
      if (!source.package_paths.includes(record.source.package_path)) source.package_paths.push(record.source.package_path);
      const row = addNode({ id: `row:${record.receipt.row_sha256}`, type: "recorded_receipt_row", row_sha256: record.receipt.row_sha256, locations: [] });
      const location = { file_sha256: record.receipt.file_sha256, package_path: record.receipt.package_path, line: record.receipt.line };
      if (!row.locations.some(value => JSON.stringify(value) === JSON.stringify(location))) row.locations.push(location);
      links.push({ source: record.case_id, target: source.id, key: "recorded_source", relation: "recorded_source", declaration_line: record.source.declaration_line });
      links.push({ source: record.case_id, target: row.id, key: "recorded_receipt_row", relation: "recorded_receipt_row", receipt_line: record.receipt.line });
    }
    return { directed: true, multigraph: true,
      graph: { schema_version: "mathcase-public-node-link-v1", record_count: PIN.recordCount, snapshot_status: manifest.status,
        snapshot_commit: PIN.commit, snapshot_sha256: hashes,
        integrity: "Snapshot checksums and every statement digest matched. Source and receipt links are recorded metadata.",
        mathematical_replay: false, semantic_equivalence_inferred: false, reuse_certified: false,
        scope: "Finite recorded Collatz families; no global convergence proof or promotion. Individual statement review remains incomplete and novelty is not assessed." },
      nodes: [...nodes.values()], links };
  }

  return Object.freeze({ PIN, parseSha256Sidecar, verifySnapshotHashes, parseCollatzStatement, githubFileUrl, validateGraph, normalizeSearch, matchesSearch, selectionVisibleInResults, summarizeConnections, relatedRecords, exportNodeLink });
});
