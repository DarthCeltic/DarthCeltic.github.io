const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../mathcase");
const html = fs.readFileSync(path.join(root, "visitor/index.html"), "utf8");
const js = fs.readFileSync(path.join(root, "visitor/workbench.js"), "utf8");
const css = fs.readFileSync(path.join(root, "visitor/workbench.css"), "utf8");
const draft = require(path.join(root, "visitor/lean-draft.js"));

test("plain-language intake makes the human review boundary explicit", () => {
  assert.match(html, /Three steps to a checked claim/);
  assert.match(html, /Run the exact target and save a receipt; a draft is not a proof/);
  assert.match(html, /What the board has recorded/);
  assert.match(html, /id="claim-review-text"/);
  assert.match(html, /id="add-claim-outline"[^>]*>Add a claim outline/);
  assert.match(html, /objects, what you are allowed to assume, and the result you want to prove/);
  assert.ok(js.includes('const outline = "I want to prove a statement about [objects].\\nAssumptions: [what is given].\\nConclusion: [what should follow].";'));
  assert.match(js, /const existing = elements\.statement\.value\.trimEnd\(\);[\s\S]*existing \? existing \+ "\\n\\n" \+ outline : outline/);
  assert.match(js, /elements\.statement\.dispatchEvent\(new Event\("input", \{ bubbles: true \}\)\)/);
  const prompt = draft.buildFormalizationPrompt({
    title: "A small claim",
    statement: "Every even number has an even half.",
    source: "theorem example : True := by trivial"
  });
  assert.match(prompt, /This is a proposal, not a verified translation/);
  assert.match(prompt, /Do not silently change the claim or invent assumptions/);
  assert.match(prompt, /The returned code is only a draft/);
  assert.match(prompt, /do not use sorry, admit, or new axioms/);
});

test("the proof editor stays embedded and offers a same-draft recovery tab", () => {
  assert.match(html, /<details id="live-panel"[^>]*hidden>\s*<summary>Lean editor<\/summary>/);
  assert.match(html, /id="run-lean"[^>]*>Open Lean editor below/);
  assert.match(html, /id="retry-lean"[^>]*>Reload from this draft/);
  assert.match(html, /id="open-lean-tab"[^>]*>Open this draft in a new tab/);
  assert.match(html, /id="live-connection-status"[^>]*aria-live="polite"/);
  assert.match(html, /The online editor’s output is not saved here/);
  assert.match(html, /import a receipt from the local check to record the result/);
  assert.match(js, /frame\.src = editorUrl\(\)/);
  assert.match(js, /elements\["run-lean"\]\.addEventListener\("click",[\s\S]*?if \(elements\["live-panel"\]\.hidden\) loadEditor\(\);/);
  assert.match(js, /elements\["retry-lean"\][\s\S]*?loadEditor\("Reloading the online editor from the code currently in this workbench…"\)/);
  assert.match(js, /This is your claim as written\. MathCase has not silently translated or proved it/);
  assert.match(js, /elements\["open-lean-tab"\]\.addEventListener\("click", \(\) => \{\s*window\.open\(editorUrl\(\), "_blank", "noopener,noreferrer"\);\s*\}\)/);
  assert.match(css, /\.live-head \.run-actions\s*\{[^}]*width:\s*100%;[^}]*max-width:\s*100%;[^}]*\}/);
});

test("the error advice offers recovery without claiming to read the hosted editor state", () => {
  assert.match(html, /“No connection to Lean”/);
  assert.match(html, /“Updating…” does not finish/);
  assert.match(html, /Lean has not checked your proof/);
  assert.match(html, /try the pinned local check below/);
  assert.doesNotMatch(js, /contentWindow\.document/);
});
