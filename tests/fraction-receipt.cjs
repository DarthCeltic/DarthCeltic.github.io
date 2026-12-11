"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { readFileSync, readdirSync, statSync } = require("node:fs");
const path = require("node:path");
const { calculate, fragment, fromFragment, verify } = require("../mathcase/visitor/fraction-receipt.js");

function makeReceipt(denominators, verdict) {
  const core = { schema: "mathcase-fraction-identity-v1", n: "157", denominators, verdict };
  return { ...core, receipt_sha256: createHash("sha256").update(JSON.stringify(core)).digest("hex") };
}

test("portable fraction link keeps the exact witness and fingerprint", async () => {
  const receipt = makeReceipt(["40", "2094", "6575160"], "IDENTITY_VERIFIED");
  const token = Buffer.from(JSON.stringify(receipt)).toString("base64url");
  const result = await verify(fromFragment("#fraction-receipt=" + token));
  assert.equal(result.statement, "4/157 = 1/40 + 1/2094 + 1/6575160");
  assert.equal(result.left, result.right);
  assert.deepEqual(result.receipt, receipt);
  assert.equal(fromFragment("#board"), null);
});

test("board separates false inputs, damaged fingerprints, and unsupported receipts", async () => {
  const falseInput = ["40", "2094", "6575161"];
  const result = await verify(makeReceipt(falseInput, "IDENTITY_FALSE"));
  assert.notEqual(result.left, result.right);
  await assert.rejects(verify(makeReceipt(falseInput, "IDENTITY_VERIFIED")), /verdict/);
  const damaged = makeReceipt(["40", "2094", "6575160"], "IDENTITY_VERIFIED");
  damaged.denominators[2] = "6575161";
  await assert.rejects(verify(damaged), /fingerprint/);
  await assert.rejects(verify(makeReceipt(["40", "2094", "6575160\n"], "IDENTITY_VERIFIED")), /format/);
  assert.throws(() => fromFragment("#fraction-receipt=" + "A".repeat(2049)), /malformed/);
  for (const token of ["AAAA", "bm90LWpzb24", ""]) {
    assert.throws(() => fromFragment("#fraction-receipt=" + token), /malformed/);
  }
});

test("activity creates portable MCP receipts and reduces unequal sums", async () => {
  const yes = await calculate("157", ["6575160", "40", "2094"]);
  const no = await calculate("157", ["2094", "40", "6575161"]);
  assert.equal(yes.receipt.receipt_sha256, "894e5a10a1ed91898bc6fd0f58e24e5449fc275e55a079f7039586ad68495b02");
  assert.equal(no.receipt.receipt_sha256, "2fb1e2e1bf58a9444de7b98c7bd85d1eef50537a0413dd288581769f10bc516e");
  for (const result of [yes, no]) {
    assert.deepEqual(await verify(fromFragment(fragment(result.receipt))), result);
  }
  assert.equal((await calculate("21", ["7", "63", "126"])).sum, "1/6");
  await assert.rejects(calculate("21", ["0", "1", "2"]), /positive/);
  await assert.rejects(calculate("21", ["7", "7", "7"]), /different/);
  await assert.rejects(calculate("1", ["1", "2", "3"]), /at least 2/);
  await assert.rejects(calculate("1".repeat(81), ["1", "2", "3"]), /80 digits/);
});

test("the work sample links replay its original and one-digit-changed fraction", async () => {
  const about = readFileSync(path.join(__dirname, "../mathcase/about.html"), "utf8");
  const links = [...about.matchAll(/href="visitor\/(#fraction-receipt=[^"]+)"/g)];
  assert.equal(links.length, 2);
  const [original, changed] = await Promise.all(links.map(([, hash]) => verify(fromFragment(hash))));
  assert.equal(original.statement, "4/157 = 1/40 + 1/2094 + 1/6575160");
  assert.equal(changed.statement, "4/157 = 1/40 + 1/2094 + 1/6575161");
  assert.equal(original.receipt.verdict, "IDENTITY_VERIFIED");
  assert.equal(changed.receipt.verdict, "IDENTITY_FALSE");
  assert.equal(BigInt(changed.left) - BigInt(changed.right), 2n);
});

test("the trust page prints the complete generated receipt fingerprint", () => {
  const expected = "894e5a10a1ed91898bc6fd0f58e24e5449fc275e55a079f7039586ad68495b02";
  const page = readFileSync(path.join(__dirname, "../mathcase/why-trust.html"), "utf8");
  const matches = [...page.matchAll(/Receipt SHA-256:\s*<code>([^<]+)<\/code>/g)];
  assert.equal(matches.length, 1);
  assert.match(matches[0][1], /^[0-9a-f]{64}$/);
  assert.equal(matches[0][1], expected);
});

test("every fraction receipt link on every public MathCase page declares and meets its expectation", async () => {
  const root = path.join(__dirname, "../mathcase");
  const htmlFiles = [];
  function walk(directory) {
    for (const name of readdirSync(directory)) {
      const file = path.join(directory, name);
      if (statSync(file).isDirectory()) walk(file);
      else if (name.endsWith(".html")) htmlFiles.push(file);
    }
  }
  walk(root);
  let found = 0;
  for (const file of htmlFiles) {
    const page = readFileSync(file, "utf8");
    for (const match of page.matchAll(/<a\b[^>]*href="(?:[^\"]*\/)?#fraction-receipt=([^\"]+)"[^>]*>/g)) {
      found += 1;
      const tag = match[0];
      const expected = tag.match(/\bdata-expect="(verified|refused|false)"/);
      assert.ok(expected, `${file} receipt link must declare data-expect`);
      const value = fromFragment("#fraction-receipt=" + match[1]);
      if (expected[1] === "refused") {
        await assert.rejects(verify(value), /fingerprint does not match/);
      } else {
        const result = await verify(value);
        assert.equal(result.receipt.verdict, expected[1] === "verified" ? "IDENTITY_VERIFIED" : "IDENTITY_FALSE");
      }
    }
  }
  assert.equal(found, 4);
});
