"use strict";

const receiptPrefix = "#kit-order-receipt=";
const schema = "mathcase-kit-order-receipt-v1";
const maxKits = 1_000_000_000;
const quantityFields = ["target_kits", "on_hand_kits", "kits_per_pack", "unusable_per_pack"];
const inputFields = [...quantityFields, "loss_assumption"];
const encoder = new TextEncoder();

function canonicalJSON(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return "{" + Object.keys(value).sort().map(key =>
      JSON.stringify(key) + ":" + canonicalJSON(value[key])
    ).join(",") + "}";
  }
  if (Array.isArray(value)) return "[" + value.map(canonicalJSON).join(",") + "]";
  return JSON.stringify(value);
}

function calculate(inputs) {
  if (!inputs || Object.keys(inputs).length !== inputFields.length) {
    throw new Error("Enter all four kit counts and choose a loss assumption.");
  }
  if (inputs.loss_assumption !== "fixed-per-pack") {
    throw new Error("An average cannot guarantee a minimum. Use a known fixed number of unusable kits per pack.");
  }
  for (const field of quantityFields) {
    const value = inputs[field];
    if (!Number.isSafeInteger(value) || value < 0 || value > maxKits) {
      throw new Error("Use whole numbers from 0 to 1 billion for the kit counts.");
    }
  }
  const usable = inputs.kits_per_pack - inputs.unusable_per_pack;
  if (usable <= 0) throw new Error("A pack needs at least one usable kit.");
  const deficit = Math.max(0, inputs.target_kits - inputs.on_hand_kits);
  const packs = Math.ceil(deficit / usable);
  const total = inputs.on_hand_kits + packs * usable;
  const previous = packs === 0 ? null : total - usable;
  return {
    usable_kits_per_pack: usable,
    deficit_kits: deficit,
    minimum_packs: packs,
    total_usable_kits: total,
    surplus_kits: total - inputs.target_kits,
    one_fewer_total_usable_kits: previous,
    one_fewer_shortfall_kits: previous === null ? null : inputs.target_kits - previous
  };
}

async function makeReceipt(inputs, cryptoAPI = globalThis.crypto) {
  const core = { schema, verdict: "KIT_ORDER_VERIFIED", inputs, result: calculate(inputs) };
  const digest = await cryptoAPI.subtle.digest("SHA-256", encoder.encode(canonicalJSON(core)));
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  return { ...core, receipt_sha256: hash };
}

function encodeReceipt(receipt) {
  const binary = Array.from(encoder.encode(canonicalJSON(receipt)), byte => String.fromCharCode(byte)).join("");
  return receiptPrefix + btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function replayReceipt(hash, cryptoAPI = globalThis.crypto) {
  const input = hash.slice(receiptPrefix.length);
  if (!hash.startsWith(receiptPrefix) || input.length > 4096 || !/^[A-Za-z0-9_-]+$/.test(input)) {
    throw new Error("Invalid kit-order link.");
  }
  const binary = atob(input.replace(/-/g, "+").replace(/_/g, "/"));
  const text = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(binary, ch => ch.charCodeAt(0)));
  const supplied = JSON.parse(text);
  if (encodeReceipt(supplied) !== hash) throw new Error("Invalid kit-order receipt encoding.");
  const computed = await makeReceipt(supplied.inputs, cryptoAPI);
  if (canonicalJSON(supplied) !== canonicalJSON(computed)) {
    throw new Error("The saved fields or fingerprint did not match the recomputation.");
  }
  return computed;
}

function startBoard() {
  const byId = id => document.getElementById(id);
  const form = byId("kit-form");
  const answer = byId("kit-answer");
  const status = byId("kit-verification");
  const error = byId("kit-error");
  const details = byId("kit-details");
  const shareLink = byId("kit-link");
  const copyStatus = byId("kit-copy-status");
  const numbers = new Intl.NumberFormat("en-US");
  let revision = 0;

  function setError(message = "") {
    error.textContent = message;
    error.hidden = !message;
  }

  function clearReceipt(message) {
    details.hidden = true;
    shareLink.value = "";
    byId("kit-open").removeAttribute("href");
    answer.textContent = "Minimum order";
    status.textContent = message;
    copyStatus.textContent = "";
  }

  function resultURL(hash = "") {
    const url = new URL(window.location.href);
    url.hash = hash;
    return url.href;
  }

  function renderReceipt(receipt, message) {
    const { inputs, result } = receipt;
    const n = value => numbers.format(value);
    const packs = result.minimum_packs;
    answer.textContent = packs === 0 ? "No order needed" : "Order " + n(packs) + (packs === 1 ? " pack" : " packs");
    status.textContent = message;
    byId("kit-yield").textContent =
      n(inputs.kits_per_pack) + " − " + n(inputs.unusable_per_pack) + " = " + n(result.usable_kits_per_pack) + " kits";
    byId("kit-deficit").textContent =
      n(result.deficit_kits) + " kits beyond the " + n(inputs.on_hand_kits) + " on hand";
    byId("kit-total").textContent = n(result.total_usable_kits) + " kits, " + n(result.surplus_kits) + " to spare";
    byId("kit-comparison").textContent = packs === 0
      ? "You already have enough usable kits."
      : n(packs - 1) + (packs === 2 ? " pack gives " : " packs give ") +
        n(result.one_fewer_total_usable_kits) + " kits, " + n(result.one_fewer_shortfall_kits) + " short";
    shareLink.value = resultURL(encodeReceipt(receipt));
    byId("kit-open").href = shareLink.value;
    byId("kit-hash").textContent = receipt.receipt_sha256;
    details.hidden = false;
  }

  function readInputs() {
    const inputs = { loss_assumption: form.elements.loss_assumption.value };
    for (const field of quantityFields) {
      const value = form.elements[field].value.trim();
      inputs[field] = /^\d+$/.test(value) ? Number(value) : NaN;
    }
    return inputs;
  }

  async function checkForm(focusResult) {
    const request = ++revision;
    setError();
    try {
      const receipt = await makeReceipt(readInputs());
      if (request !== revision) return;
      renderReceipt(receipt, "Checked in this browser.");
      if (focusResult) {
        history.replaceState(history.state, "", shareLink.value);
        answer.focus();
      }
    } catch (error) {
      if (request !== revision) return;
      clearReceipt("Check the assumptions and try again.");
      setError(error.message);
    }
  }

  async function openLink() {
    const hash = window.location.hash;
    if (!hash.startsWith(receiptPrefix)) return false;
    const request = ++revision;
    setError();
    clearReceipt("Checking the shared receipt.");
    try {
      const receipt = await replayReceipt(hash);
      if (request !== revision) return true;
      for (const field of inputFields) form.elements[field].value = receipt.inputs[field];
      renderReceipt(receipt, "Receipt replayed. The steps and fingerprint match.");
    } catch {
      if (request !== revision) return true;
      clearReceipt("No checked result for this link.");
      setError("This kit-order receipt could not be verified. You can enter the numbers and check them here.");
    }
    return true;
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    checkForm(true);
  });
  form.addEventListener("input", () => {
    revision += 1;
    setError();
    clearReceipt("Check the edited numbers to update the result.");
    if (window.location.hash.startsWith(receiptPrefix)) {
      history.replaceState(history.state, "", resultURL());
    }
  });
  byId("kit-copy").addEventListener("click", async () => {
    const link = shareLink.value;
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      if (shareLink.value === link) copyStatus.textContent = "Receipt link copied.";
    } catch {
      shareLink.focus();
      shareLink.select();
      copyStatus.textContent = "Copy the selected link.";
    }
  });
  window.addEventListener("hashchange", openLink);
  openLink().then(opened => {
    if (!opened) checkForm(false);
  });
}

if (typeof module === "object" && module.exports) {
  module.exports = { calculate, makeReceipt, encodeReceipt, replayReceipt };
} else {
  startBoard();
}
