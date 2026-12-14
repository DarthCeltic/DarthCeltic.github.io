const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const core = require("../mathcase/knowledge-graph-core.js");
const directory = path.join(__dirname, "../mathcase/evidence/knowledge-graph/public-slice-v1");
const hash = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
function files() {
  return {manifestBytes: fs.readFileSync(path.join(directory, "manifest.json")),
    indexBytes: fs.readFileSync(path.join(directory, "index.jsonl")),
    recordBytes: fs.readFileSync(path.join(directory, "records.jsonl")),
    manifestSidecar: fs.readFileSync(path.join(directory, "manifest.sha256"), "utf8"),
    recordsSidecar: fs.readFileSync(path.join(directory, "records.sha256"), "utf8")};
}

test("exports all 4262 public records with typed source/receipt links and unchanged limits", async () => {
  const input = files();
  const records = input.recordBytes.toString("utf8").trim().split("\n").map(JSON.parse);
  const graph = await core.exportNodeLink(input, async bytes => hash(bytes));
  assert.equal(graph.directed, true);
  assert.equal(graph.multigraph, true);
  assert.equal(graph.graph.schema_version, "mathcase-public-node-link-v1");
  assert.equal(graph.graph.record_count, 4262);
  assert.equal(graph.graph.mathematical_replay, false);
  assert.equal(graph.graph.semantic_equivalence_inferred, false);
  assert.equal(graph.graph.reuse_certified, false);
  assert.equal(graph.links.length, 8524);
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  assert.equal(nodes.size, graph.nodes.length);
  assert.equal(graph.nodes.filter(node => node.type === "theorem_record").length, 4262);
  assert.equal(graph.nodes.filter(node => node.type === "recorded_source").length, new Set(records.map(r => r.source.sha256)).size);
  assert.equal(graph.nodes.filter(node => node.type === "recorded_receipt_row").length, new Set(records.map(r => r.receipt.row_sha256)).size);
  const edges = new Map();
  for (const link of graph.links) {
    assert.ok(nodes.has(link.source) && nodes.has(link.target));
    const key = JSON.stringify([link.source, link.target, link.key]);
    assert.equal(edges.has(key), false); edges.set(key, link);
  }
  for (const record of records) {
    const node = nodes.get(record.case_id);
    for (const field of ["lean_statement_exact", "statement_sha256", "lean_status", "m0_status", "m4_status", "novelty_status", "claim_limit", "sorryAx", "axioms"]) assert.deepEqual(node[field], record[field]);
    assert.ok(edges.has(JSON.stringify([record.case_id, "source:" + record.source.sha256, "recorded_source"])));
    assert.ok(edges.has(JSON.stringify([record.case_id, "row:" + record.receipt.row_sha256, "recorded_receipt_row"])));
  }
});

test("rejects a changed data byte before export", async () => {
  const input = files(); input.recordBytes[0] ^= 1;
  await assert.rejects(core.exportNodeLink(input, async bytes => hash(bytes)), /checksum chain/);
});

test("rechecks every statement digest, even when the enclosing file is consistently rebound", async () => {
  const input = files();
  const records = input.recordBytes.toString("utf8").trim().split("\n").map(JSON.parse);
  records[0].lean_statement_exact += " ";
  input.recordBytes = Buffer.from(records.map(row => JSON.stringify(row)).join("\n") + "\n");
  input.recordsSidecar = hash(input.recordBytes) + "  records.jsonl\n";
  await assert.rejects(core.exportNodeLink(input, async bytes => hash(bytes)), /statement.*digest/);
});

test("refuses missing/oversized files and preserves analytics-free graph entry pages", async () => {
  await assert.rejects(core.exportNodeLink(null, async bytes => hash(bytes)), /Load and verify/);
  const input = files(); input.manifestBytes = Buffer.alloc(4097);
  await assert.rejects(core.exportNodeLink(input, async bytes => hash(bytes)), /snapshot bytes/);
  for (const file of ["knowledge-graph.html", "mathcase/knowledge-graph.html"]) {
    const html = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
    assert.doesNotMatch(html, /src="\/page-views\.js/);
    assert.match(html, /data-no-analytics/);
  }
});
