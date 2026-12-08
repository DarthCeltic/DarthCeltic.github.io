"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const about = fs.readFileSync(path.join(__dirname, "..", "mathcase", "about.html"), "utf8");
assert.match(about, /Two engines, one record/);
assert.match(about, /question -&gt; checker -&gt; receipt/);
assert.match(about, /claim -&gt; workbench -&gt; evidence -&gt; registry -&gt; checker/);
assert.match(about, /aria-label="MathCase two-engine hand-off"/);

console.log("PASS two-engine diagram is visible on the public About page");
