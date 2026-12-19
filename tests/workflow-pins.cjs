const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("Pages workflow pins every third-party action to a full commit", () => {
  const workflow = fs.readFileSync(
    path.join(__dirname, "../.github/workflows/mathcase-pages-checks.yml"),
    "utf8",
  );
  const uses = [...workflow.matchAll(/uses:\s*([^\s#]+)/g)].map((match) => match[1]);
  assert.ok(uses.length > 0);
  for (const action of uses) {
    if (action.startsWith("./")) continue;
    const at = action.lastIndexOf("@");
    assert.notEqual(at, -1, `action has no revision: ${action}`);
    assert.match(action.slice(at + 1), /^[0-9a-f]{40}$/i, `action is not pinned: ${action}`);
  }
});

test("automatic publishing fetches the compatibility baseline", () => {
  const workflow = fs.readFileSync(
    path.join(__dirname, "../.github/workflows/mathcase-auto-publish.yml"),
    "utf8",
  );
  assert.match(workflow, /git fetch --no-tags --depth=1 origin 6f88d748f6415205502ea1352a90dd431154a51b/);
});
