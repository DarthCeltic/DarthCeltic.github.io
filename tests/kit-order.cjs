"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createHash, webcrypto } = require("node:crypto");
const { makeReceipt, encodeReceipt, replayReceipt } = require("../mathcase/visitor/kit-order.js");

const inputs = {
  target_kits: 120,
  on_hand_kits: 9,
  kits_per_pack: 18,
  unusable_per_pack: 3,
  loss_assumption: "fixed-per-pack"
};

test("browser receipts match the MCP fingerprints and exact pack comparisons", async () => {
  const cases = [
    [120, 8, 129, 114, 6, "0d9c82da3f4963409dab08f9aad1869525be14a833e4e9f62418883cac3707c9"],
    [130, 9, 144, 129, 1, "b1bc780cb0c169148679b23364e1df42b1d2b882d9842d07f663cce05de5ddf8"],
    [9, 0, 9, null, null, "65703de20a1d67e02782a3c4a55ef6f32e82ad288a747ec079048a5ab1557581"]
  ];
  for (const [target, minimum, total, previous, shortfall, fingerprint] of cases) {
    const receipt = await makeReceipt({ ...inputs, target_kits: target }, webcrypto);
    assert.equal(receipt.receipt_sha256, fingerprint);
    assert.equal(receipt.result.minimum_packs, minimum);
    assert.equal(receipt.result.total_usable_kits, total);
    assert.equal(receipt.result.one_fewer_total_usable_kits, previous);
    assert.equal(receipt.result.one_fewer_shortfall_kits, shortfall);
    assert.deepEqual(await replayReceipt(encodeReceipt(receipt), webcrypto), receipt);
  }
});

test("replay refuses altered arithmetic even with a valid digest", async () => {
  const receipt = await makeReceipt(inputs, webcrypto);
  const [prefix, encoded] = encodeReceipt(receipt).split("=");
  const damaged = JSON.parse(Buffer.from(encoded, "base64url"));
  delete damaged.receipt_sha256;
  damaged.result.minimum_packs = 7;
  damaged.receipt_sha256 = createHash("sha256").update(JSON.stringify(damaged)).digest("hex");
  assert.equal(damaged.receipt_sha256, "d68af4496036fff7560ef6a71cc4824f4dc87154a9aeea04c9c887f523920397");
  await assert.rejects(replayReceipt(encodeReceipt(damaged), webcrypto), /recomputation/);
  const receivedJSON = Buffer.from(encoded, "base64url").toString("utf8");
  for (const text of [
    receivedJSON.replace('"minimum_packs":8', '"minimum_packs":8.0'),
    receivedJSON.replace('"minimum_packs":8', '"minimum_packs":8,"minimum_packs":8')
  ]) {
    const changed = prefix + "=" + Buffer.from(text).toString("base64url");
    await assert.rejects(replayReceipt(changed, webcrypto), /encoding/);
  }
  await assert.rejects(replayReceipt(prefix + "=" + encoded + "A", webcrypto));
  await assert.rejects(
    replayReceipt(encodeReceipt({ ...receipt, inputs: { ...inputs, target_kits: 130 } }), webcrypto),
    /recomputation/
  );
});

test("the minimum requires fixed losses and usable kits in every pack", async () => {
  await assert.rejects(makeReceipt({ ...inputs, loss_assumption: "average-or-unknown" }, webcrypto), /average/);
  await assert.rejects(makeReceipt({ ...inputs, unusable_per_pack: 18 }, webcrypto), /one usable kit/);
  await assert.rejects(makeReceipt({ ...inputs, target_kits: "120" }, webcrypto), /whole numbers/);
});
