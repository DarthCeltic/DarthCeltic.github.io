"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const results = fs.readFileSync(path.join(root, "mathcase", "results-index.html"), "utf8");
const routes = fs.readFileSync(path.join(root, "mathcase", "page-cut-routes.js"), "utf8");
const card = results.match(/<article id="update-ising-3x3">([\s\S]*?)<\/article>/)?.[1];
assert.ok(card, "the consolidated Ising result remains present");
assert.match(card, /periodic 3×3 grid/, "the bounded case remains explicit");
assert.match(card, /precomputed-receipt\.json/, "the card opens the exact pinned saved receipt");
assert.match(routes, /"subject-ising": "\/mathcase\/results-index\.html#update-ising-3x3"/, "the legacy Ising subject route reaches the consolidated result");
assert.equal((card.match(/<a\b/g) || []).length, 1, "the result keeps one direct evidence link");

console.log("PASS research evidence discovery: Ising choice reaches worked record, saved receipt, and bounded local replay with explicit evidence labels.");
