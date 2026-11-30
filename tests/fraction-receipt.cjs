"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { fromFragment, verify } = require("../mathcase/visitor/fraction-receipt.js");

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
});
