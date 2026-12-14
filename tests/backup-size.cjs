const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

test("backup rejects actual formatted bytes over 4 MiB, preserving the draft and reporting no success", async () => {
  const source = fs.readFileSync(path.join(__dirname, "../mathcase/visitor/workbench.js"), "utf8");
  const start = source.indexOf('elements["export-case"].addEventListener');
  const end = source.indexOf('\nelements["import-case"].addEventListener', start);
  assert.ok(start > 0 && end > start);
  let handler;
  const item = {id: "example", title: "", statement: "", notes: "", source: '"'.repeat(2 * 1024 * 1024), draftQuestion: "What is 5 + 8?"};
  const status = {textContent: ""};
  const downloads = [];
  vm.runInNewContext(source.slice(start, end), {
    elements: {"export-case": {addEventListener: (_, fn) => {handler = fn;}},
      "case-export-status": status, "pipeline-claim": {value: item.draftQuestion}},
    active: () => item, captureCurrentDraft() {}, filename: () => "Example.lean",
    maxCaseBytes: 4 * 1024 * 1024, TextEncoder,
    downloadText: (...args) => downloads.push(args),
  });
  await handler();
  assert.equal(downloads.length, 0);
  assert.match(status.textContent, /^Backup not created:.*4 MiB/);
  assert.equal(item.draftQuestion, "What is 5 + 8?");
  item.source = "";
  await handler();
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0][0], "mathcase-question.json");
  assert.equal(JSON.parse(downloads[0][1]).draft_question, "What is 5 + 8?");
  assert.ok(new TextEncoder().encode(downloads[0][1]).byteLength < 4 * 1024 * 1024);
  assert.match(status.textContent, /^Backup download requested/);
  item.source = '"'.repeat(2 * 1024 * 1024);
  await handler();
  assert.equal(downloads.length, 1);
  assert.match(status.textContent, /^Backup not created:.*4 MiB/);
});
