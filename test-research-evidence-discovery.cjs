"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const cases = fs.readFileSync(path.join(__dirname, "mathcase", "cases.html"), "utf8");
const results = fs.readFileSync(path.join(__dirname, "mathcase", "results-index.html"), "utf8");
const work = fs.readFileSync(path.join(__dirname, "mathcase", "work.html"), "utf8");

const subject = cases.match(/<div class="subject-body" id="subject-ising">([\s\S]*?)<\/div>\s*<\/details>/)?.[1];
assert.ok(subject, "the Ising subject card is discoverable");
assert.match(subject, /saved record/i, "the card distinguishes saved evidence");
assert.match(subject, /local checker/i, "the card distinguishes a local checker");
assert.match(subject, /href="work\.html#ising-counts"/, "the card opens the worked result");
assert.match(subject, /href="results-index\.html#ising-counts"/, "the card opens the saved result index");
assert.match(subject, /ising-3x3-fixed-up-logconcavity-v1\/precomputed-receipt\.json/, "the card opens a real saved receipt");
assert.match(subject, /ising-width9-joint-density-v1/, "the card retains the wider replay path");

const record = cases.match(/<article class="case-card-page" id="ising-3x3-fixed-up">([\s\S]*?)<\/article>/)?.[1];
assert.ok(record, "the 3x3 case record remains present");
assert.match(record, /Open the saved 3×3 receipt/, "the chosen case opens its saved evidence directly");
assert.match(record, /2⁹ = 512/, "the bounded local computation remains explicit");

assert.match(results, /id="ising-counts"/, "the saved result index target remains present");
assert.match(work, /id="ising-counts"/, "the worked result target remains present");

console.log("PASS research evidence discovery: Ising choice reaches worked record, saved receipt, and bounded local replay with explicit evidence labels.");
