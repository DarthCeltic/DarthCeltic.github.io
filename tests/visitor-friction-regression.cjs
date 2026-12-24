const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../mathcase");
const classroomJS = fs.readFileSync(path.join(root, "visitor/classroom.js"), "utf8");
const classroomCSS = fs.readFileSync(path.join(root, "visitor/tools.css"), "utf8");
const triangleJS = fs.readFileSync(path.join(root, "triangle-game.js"), "utf8");
const workbenchHTML = fs.readFileSync(path.join(root, "visitor/index.html"), "utf8");
const aboutHTML = fs.readFileSync(path.join(root, "about.html"), "utf8");
const workbenchJS = fs.readFileSync(path.join(root, "visitor/workbench.js"), "utf8");
const pyodideJS = fs.readFileSync(path.join(root, "visitor/pyodide-engine.js"), "utf8");
const pyodideWorkerJS = fs.readFileSync(path.join(root, "visitor/pyodide-worker.js"), "utf8");
const roadmapHTML = fs.readFileSync(path.join(root, "roadmap.html"), "utf8");
const showcaseCSS = fs.readFileSync(path.join(root, "showcase.css"), "utf8");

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
  assert.match(triangleJS, /function colorEdge\(edge, color\) \{[\s\S]*colors\.set\(edge\.key, color\);/);
  assert.match(triangleJS, /function loadSample\(\) \{[\s\S]*for \(const edge of edges\) colorEdge\(edge,/);
  assert.match(triangleJS, /All \$\{edges\.length\} lines are colored/);
  assert.match(triangleJS, /This checks this coloring only/);
  assert.doesNotMatch(triangleJS, /saved AI proof mistake on a different problem/);
  assert.doesNotMatch(triangleJS, /triangle-case-story|status\.after\(story\)/);
});

test("a rejected triangle receipt clears the old checked result", () => {
  assert.match(triangleJS, /lastResult = null;[\s\S]*markTriangle\(null\);[\s\S]*updateReceiptButton\(\);[\s\S]*announce\(message, "error"\)/);
});

test("the non-coder path offers a safe local Lean scaffold", () => {
  assert.match(workbenchHTML, /id="make-starter"[^>]*>Generate a local Lean scaffold</);
  assert.match(workbenchHTML, /id="start-formalize"[^>]*>Prepare a draft request</);
  assert.match(workbenchHTML, /This is starter code\. It keeps your words in a comment/);
  assert.match(workbenchJS, /function starterSource\(item, theoremName\)/);
  assert.ok(workbenchJS.includes('.replace(/\\*\\//g, "* /")'));
  assert.match(workbenchJS, /theorem \$\{theoremName\} : True := by/);
  assert.match(workbenchJS, /Proof code already exists[\s\S]*will not overwrite it/);
  assert.match(workbenchJS, /elements\["start-formalize"\][\s\S]*elements\["copy-formalization"\]\?\.click\(\)/);
});

test("the non-coder path conservatively interprets closed arithmetic only", () => {
  assert.match(workbenchHTML, /id="make-arithmetic"[^>]*>Interpret a simple arithmetic claim</);
  assert.match(workbenchHTML, /The board answers arithmetic and the kinds of question on the Coverage page/);
  assert.match(workbenchJS, /function parseConcreteNatEquality\(statement\)/);
  assert.ok(workbenchJS.includes('.replace(/\\bplus\\b/gi, "+")'));
  assert.ok(workbenchJS.includes('formalTarget: "(" + left + " : Nat) = (" + right + " : Nat)"'));
  assert.match(workbenchJS, /theorem \$\{theoremName\} : \$\{parsed\.formalTarget\} := by/);
  assert.ok(workbenchJS.includes('.replace(/\\/-/g, "/ -").replace(/-\\//g, "- /")'));
  assert.match(workbenchJS, /outside the conservative arithmetic interpreter/);
});

test("the plain-text pipeline teaches, stays local, and hydrates shared claims", () => {
  const pipelineJS = fs.readFileSync(path.join(root, "visitor/pipeline.js"), "utf8");
  assert.match(workbenchHTML, /id="pipeline-claim"/);
  assert.match(workbenchHTML, /id="pipeline-run"[^>]*>Check my question/);
  assert.match(workbenchHTML, /No AI service is called and it costs nothing/);
  assert.doesNotMatch(workbenchHTML, /class="pipeline-boundary"/);
  assert.match(workbenchJS, /function decodePipelineShare()/);
  assert.match(workbenchJS, /function startLocalPipeline()/);
  assert.match(workbenchJS, /shared_link_opened/);
  assert.match(pipelineJS, /window\.MathCasePipeline/);
  assert.match(pipelineJS, /startPipeline/);
  assert.match(pipelineJS, /ENGINE_UNAVAILABLE/);
  assert.match(workbenchHTML, /Problem type/);
  assert.match(workbenchHTML, /How MathCase worked it out/);
  assert.match(workbenchHTML, /id="pipeline-answer-details"/);
  assert.match(workbenchHTML, /id="pipeline-answer-note"/);
  assert.match(workbenchHTML, /id="pipeline-answer-help"/);
  assert.match(workbenchJS, /An answer is only called checked when it has a receipt/);
  assert.match(workbenchJS, /const unmatchedQuestion = declinedWithoutTarget/);
  assert.ok(workbenchJS.includes('Try: "What is 12 × 12?" or "Is 91 prime?"'));
  assert.doesNotMatch(workbenchJS, /const explanation = String\(state\.teaching/);
  assert.doesNotMatch(workbenchJS, /const clarifications = questions/);
  assert.doesNotMatch(workbenchJS, /const typeable = questions/);
  assert.match(roadmapHTML, /Read the public wiki/);
  assert.match(showcaseCSS, /font: 400 clamp\(1\.8rem, 3vw, 2\.75rem\)/);
});

test("the browser engine can retry a failed load without a page reload", () => {
  assert.match(pyodideJS, /const LOAD_TIMEOUT_MS = 45_000/);
  assert.match(pyodideJS, /state\.status === "FAILED"[\s\S]*resetAfterFailure\(\)/);
  assert.match(pyodideJS, /function resetAfterFailure\(\)[\s\S]*state\.status = "NOT_LOADED"/);
  assert.match(pyodideJS, /state\.errorCode = ""[\s\S]*firstCheck = true/);
  // The wording before the time depends on what the answer rests on.
  assert.match(workbenchJS, /checked this claim/);
  assert.match(workbenchJS, /(?:checked this claim|\$\{did\}) in \$\{state\.browserEngine\.check_ms\} ms/);
  assert.match(workbenchJS, /first check takes a few seconds/);
  assert.match(workbenchJS, /is unavailable; nothing was checked/);
  assert.match(workbenchJS, /loaded; no receipt was produced/);
  assert.doesNotMatch(workbenchJS, /receipt · \$\{state\.browserEngine\.check_ms \?\? "\?"\}/);
});

test("the browser engine runs in one verified worker bundle", () => {
  assert.match(pyodideJS, /new Worker\(workerBlobUrl, \{ type: "module" \}\)/);
  assert.match(pyodideJS, /WORKER_EXPECTED_SHA256/);
  assert.match(pyodideJS, /crypto\.subtle\.digest\("SHA-256"/);
  assert.match(pyodideJS, /pyodide-worker\.js/);
  assert.match(pyodideWorkerJS, /self\.onmessage/);
  assert.match(pyodideWorkerJS, /import\(PYODIDE_MODULE_URL\)/);
  assert.match(pyodideWorkerJS, /from mathcase\.connect\.pipeline import start_pipeline/);
  assert.match(workbenchHTML, /class="visitor-support"/);
  assert.match(workbenchHTML, /Open support and diagnostics/);
});

test("the browser bundle pins the same complete pipeline source set", () => {
  const sourceList = (text, name) => {
    const match = text.match(new RegExp(`const ${name} = \\[(\\s|.)*?\\];`));
    assert.ok(match, `${name} is declared`);
    return match[0].replace(/\s+/g, "");
  };
  assert.equal(sourceList(pyodideJS, "SOURCE_FILES"), sourceList(pyodideWorkerJS, "SOURCE_FILES"));
  assert.equal(sourceList(pyodideJS, "DATA_FILES"), sourceList(pyodideWorkerJS, "DATA_FILES"));
  assert.match(pyodideJS, /mathcase\/connect\/guided_loop\.py/);
  assert.match(pyodideJS, /config\/taste-style-reference-proposal\.json/);
  const expected = pyodideJS.match(/const WORKER_EXPECTED_SHA256 = "([0-9a-f]{64})"/)[1];
  const actual = require("node:crypto").createHash("sha256")
    .update(pyodideWorkerJS, "utf8").digest("hex");
  assert.equal(expected, actual);
});

test("all board script cache labels derive from the pinned source and site revisions", () => {
  const revision = pyodideJS.match(/const SOURCE_REVISION = "([0-9a-f]{40})"/)[1];
  for (const script of ["pyodide-engine.js", "pipeline.js", "workbench.js"]) {
    assert.match(workbenchHTML, new RegExp(`${script}\\?v=${revision}-[0-9a-f]{7,64}`));
  }
});

test("the public about page explains how a non-developer adds MathCase to chat", () => {
  assert.match(aboutHTML, /id="add-to-chat"/);
  assert.match(aboutHTML, /https:\/\/mathcase-mcp\.onrender\.com\/mcp/);
  assert.match(aboutHTML, /No AI service is called and no paid credits are used/);
  assert.match(aboutHTML, /cost and consent screen/);
});

test("automatic board titles follow the latest question unless the visitor edits the title", () => {
  assert.match(workbenchJS, /titleLocked = typeof item\.titleLocked === "boolean"/);
  assert.match(workbenchJS, /title: destination\.titleLocked \? destination\.title : shortTitle/);
  assert.match(workbenchJS, /titleLocked: Boolean\(destination\.titleLocked\)/);
  assert.match(workbenchJS, /titleLocked: true, filename: ""/);
});

test("value questions show their expression and value", () => {
  const pipelineJS = fs.readFileSync(path.join(root, "visitor/pipeline.js"), "utf8");
  assert.match(pipelineJS, /headline: formalization\.plain_answer \|\| "Checked result available"/);
  assert.doesNotMatch(pipelineJS, /(?:plainAnswer|legacyReceiptProjection)\(/);
});

test("the narrow first screen keeps the guide and board actions in a readable order", () => {
  const homeHTML = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const homeCSS = fs.readFileSync(path.join(root, "home.css"), "utf8");
  const judgingCSS = fs.readFileSync(path.join(root, "judging.css"), "utf8");
  const workbenchCSS = fs.readFileSync(path.join(root, "visitor/workbench.css"), "utf8");

  assert.equal((homeHTML.match(/id="judge-guide"/g) || []).length, 1);
  assert.ok(homeHTML.indexOf('id="judge-guide"') < homeHTML.indexOf('<aside class="sc-receipt"'));
  assert.match(homeHTML, /class="byline-links"/);
  const nav = /<nav aria-label="Main navigation">([\s\S]*?)<\/nav>/.exec(homeHTML);
  assert.ok(nav);
  assert.equal((nav[1].match(/<a\b/g) || []).length, 7);
  assert.doesNotMatch(judgingCSS, /min-width:\s*320px/);
  assert.doesNotMatch(judgingCSS, /overflow-x:\s*hidden/);
  assert.match(homeCSS, /\.home-header nav\s*\{[\s\S]*grid-template-columns:\s*repeat\(3, minmax\(0, 1fr\)/);
  assert.match(workbenchCSS, /\.board-heading-actions\s*\{[\s\S]*grid-template-columns:\s*1fr/);
  assert.match(workbenchCSS, /\.board-start-actions\s*\{[\s\S]*grid-template-columns:\s*minmax\(0, 1fr\)/);
});
