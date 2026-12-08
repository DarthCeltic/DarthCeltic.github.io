"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..", "mathcase");
const page = fs.readFileSync(path.join(root, "provider-consent.html"), "utf8");
const script = fs.readFileSync(path.join(root, "provider-consent.js"), "utf8");

test("provider consent is a local, explicit, secret-free disclosure surface", () => {
  assert.match(page, /mathcase-provider-consent-v1/);
  assert.match(page, /id="allow-network"/);
  assert.match(page, /id="confirm"/);
  assert.match(page, /Download JSON/);
  assert.match(page, /connect-src 'none'/);
  assert.match(page, /No request was sent/);
  assert.match(script, /PENDING_CONFIRMATION/);
  assert.match(script, /CONSENT_GRANTED/);
  assert.match(script, /credentials_stored: false/);
  assert.match(script, /token\|secret\|password\|credential/);
  assert.doesNotMatch(script, /fetch\s*\(/);
  assert.doesNotMatch(script, /XMLHttpRequest/);
});

test("scoreboard and home link to the consent boundary", () => {
  for (const name of ["index.html", "scoreboard.html"]) {
    const html = fs.readFileSync(path.join(root, name), "utf8");
    assert.match(html, /provider-consent\.html/);
  }
});

