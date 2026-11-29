const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../mathcase");
const classroomJS = fs.readFileSync(path.join(root, "visitor/classroom.js"), "utf8");
const classroomCSS = fs.readFileSync(path.join(root, "visitor/tools.css"), "utf8");
const triangleJS = fs.readFileSync(path.join(root, "triangle-game.js"), "utf8");
const workbenchHTML = fs.readFileSync(path.join(root, "visitor/index.html"), "utf8");
const workbenchJS = fs.readFileSync(path.join(root, "visitor/workbench.js"), "utf8");

test("populated classroom SHA-256 fingerprints stay inside a 390px layout", () => {
  const digest = "a".repeat(64);
  const viewport = 390;
  const pageGutters = 24;
  const cardPadding = 32;
  const estimatedMonospaceColumns = Math.floor((viewport - pageGutters - cardPadding) / 8);

  assert.equal(digest.length, 64);
  assert.ok(digest.length > estimatedMonospaceColumns);
  assert.match(classroomJS, /function addFingerprintDisclosure\(parent, summaryText, value\)/);
  assert.match(classroomJS, /addFingerprintDisclosure\(brief, "Show the exact statement fingerprint", value\.lean_statement_sha256\)/);
  assert.match(classroomJS, /addFingerprintDisclosure\(panel, "Show the exact statement fingerprint", targetDigest\)/);
  assert.match(classroomCSS, /\.fingerprint-value\s*\{[^}]*overflow-wrap:\s*anywhere;[^}]*\}/s);
  assert.match(classroomCSS, /\.assignment-brief,\s*#review-content\s*\{[^}]*min-width:\s*0;[^}]*\}/s);
});

test("the triangle result stays on the coloring the visitor just checked", () => {
  assert.match(triangleJS, /This checks this coloring only/);
  assert.doesNotMatch(triangleJS, /saved AI proof mistake on a different problem/);
  assert.doesNotMatch(triangleJS, /triangle-case-story|status\.after\(story\)/);
});

test("a rejected triangle receipt clears the old checked result", () => {
  assert.match(triangleJS, /lastResult = null;[\s\S]*markTriangle\(null\);[\s\S]*updateReceiptButton\(\);[\s\S]*announce\(message, "error"\)/);
});

test("the non-coder path offers a safe local Lean scaffold", () => {
  assert.match(workbenchHTML, /id="make-starter"[^>]*>Generate a local Lean scaffold</);
  assert.match(workbenchHTML, /scaffold is starter code, not a translation or proof/);
  assert.match(workbenchJS, /function starterSource\(item, theoremName\)/);
  assert.ok(workbenchJS.includes('.replace(/\\*\\//g, "* /")'));
  assert.match(workbenchJS, /theorem \$\{theoremName\} : True := by/);
  assert.match(workbenchJS, /Proof code already exists[\s\S]*will not overwrite it/);
});
