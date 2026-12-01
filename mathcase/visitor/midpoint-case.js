"use strict";

const SOURCE_SHA256 = "5c681f34857d51e38e23f8de86aeea29a38eb685c20a5d692d09ff32cf8e0261";
const SOURCE_URL = "https://github.com/DarthCeltic/MathCase/blob/94d1f2cb9c7768df31e0766f5ef986cd5b270da9/reproduction/coordinate-right-triangle-midpoint-general-v1/GeometryGeneral.lean";
const CHECKER_VERSION = "mathcase-coordinate-midpoint-case-v1";
const DRAFT_KEY = "mathcase.visitor.midpoint.v1.draft";
const FRAGMENT_PREFIX = "#midpoint-receipt=";
const LIMIT = 1000000;
const IDS = ["ax", "ay", "bx", "by", "cx", "cy"];
const elements = Object.fromEntries(Array.from(document.querySelectorAll("[id]"), node => [node.id, node]));
let lastReceipt = null;
let fragmentLoadId = 0;

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, sortKeys(value[key])]));
}

function canonical(value) {
  const copy = JSON.parse(JSON.stringify(value));
  delete copy.receipt_sha256;
  return JSON.stringify(sortKeys(copy));
}

function fromFragment(hash) {
  if (!hash.startsWith(FRAGMENT_PREFIX)) return null;
  const token = hash.slice(FRAGMENT_PREFIX.length);
  if (!/^[A-Za-z0-9_-]{1,4096}$/.test(token)) throw new Error("The midpoint receipt link is malformed.");
  const normalized = token.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const bytes = Uint8Array.from(atob(padded), character => character.charCodeAt(0));
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

async function sha256(text) {
  if (!window.crypto?.subtle) throw new Error("This browser cannot calculate a receipt fingerprint.");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function readInteger(id) {
  const raw = elements[id].value.trim();
  if (!/^-?\d+$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= -LIMIT && value <= LIMIT ? value : null;
}

function readPoints() {
  const values = Object.fromEntries(IDS.map(id => [id, readInteger(id)]));
  return IDS.every(id => values[id] !== null) ? values : null;
}

function bigint(value) { return BigInt(value); }

function calculate(points) {
  if (!points) return { status: "UNSUPPORTED_INPUT", message: `Use whole-number coordinates from −${LIMIT.toLocaleString()} through ${LIMIT.toLocaleString()}.` };
  const ax = bigint(points.ax), ay = bigint(points.ay), bx = bigint(points.bx), by = bigint(points.by), cx = bigint(points.cx), cy = bigint(points.cy);
  const ux = bx - ax, uy = by - ay, vx = cx - ax, vy = cy - ay;
  const dot = ux * vx + uy * vy;
  const twoM = [bx + cx, by + cy];
  const doubledPoints = [[2n * ax, 2n * ay], [2n * bx, 2n * by], [2n * cx, 2n * cy]];
  const fourSquaredDistances = doubledPoints.map(([x, y]) => {
    const dx = twoM[0] - x, dy = twoM[1] - y;
    return dx * dx + dy * dy;
  });
  const equal = fourSquaredDistances.every(value => value === fourSquaredDistances[0]);
  const result = {
    dot_product: dot.toString(),
    midpoint_twice: twoM.map(value => value.toString()),
    four_squared_distances: fourSquaredDistances.map(value => value.toString()),
    equal_squared_distances: equal,
    residual_identity: (fourSquaredDistances[0] - fourSquaredDistances[1]).toString(),
  };
  if (dot === 0n && equal) {
    return { status: "RIGHT_ANGLE_EQUAL_DISTANCES", message: "The vectors are perpendicular, and the midpoint is equally far from all three corners.", computed: result };
  }
  return { status: "NOT_RIGHT_ANGLE", message: "The two vectors are not perpendicular, so the right-triangle theorem does not apply to this input.", computed: result };
}

function receiptFor(points, calc) {
  if (!points || !calc.computed) return null;
  return {
    schema_version: "mathcase-coordinate-midpoint-receipt-v1",
    checker_version: CHECKER_VERSION,
    theorem: {
      source_url: SOURCE_URL,
      source_sha256: SOURCE_SHA256,
      scope: "general real-coordinate theorem; this page evaluates integer-coordinate examples exactly",
    },
    input: { A: [points.ax, points.ay], B: [points.bx, points.by], C: [points.cx, points.cy] },
    computed: calc.computed,
    status: calc.status,
    verification_kind: "exact integer arithmetic; no Lean process run",
  };
}

function statusClass(status) {
  if (status === "RIGHT_ANGLE_EQUAL_DISTANCES") return "status-right";
  if (status === "NOT_RIGHT_ANGLE") return "status-changed";
  return "status-inconclusive";
}

function fraction(value) {
  const n = BigInt(value);
  return n % 4n === 0n ? (n / 4n).toString() : `${n.toString()}/4`;
}

function render(calc, imported = false) {
  const panel = elements["midpoint-result"];
  panel.className = `midpoint-result ${statusClass(calc.status)}`;
  panel.replaceChildren();
  const heading = document.createElement("h3");
  heading.textContent = calc.status === "RIGHT_ANGLE_EQUAL_DISTANCES" ? "Right angle · equal distances" : calc.status === "NOT_RIGHT_ANGLE" ? "Changed condition · not a right angle" : "Check the input";
  panel.append(heading);
  const message = document.createElement("p"); message.textContent = calc.message; panel.append(message);
  if (calc.computed) {
    const list = document.createElement("ul");
    const lines = [
      `Dot product: ${calc.computed.dot_product}.`,
      `Twice the midpoint is (${calc.computed.midpoint_twice[0]}, ${calc.computed.midpoint_twice[1]}).`,
      `Squared distances to A, B, C: ${calc.computed.four_squared_distances.map(fraction).join(", ")}.`,
      `Exact check: ${calc.computed.equal_squared_distances ? "all three match" : "they do not all match"}.`,
    ];
    for (const line of lines) { const item = document.createElement("li"); item.textContent = line; list.append(item); }
    panel.append(list);
  }
  elements["download-receipt"].disabled = !lastReceipt;
  if (imported) elements["receipt-status"].textContent = "Receipt loaded: its fingerprint, source version, and stored result match. Select Check this case to recompute the arithmetic.";
  else if (lastReceipt) elements["receipt-status"].textContent = "This browser remembers your inputs. Save this result to repeat the check elsewhere; loading confirms the fingerprint, and Check this case recomputes the math.";
  else elements["receipt-status"].textContent = "There is no result receipt to save until all six coordinates are valid integers.";
  elements["receipt-status"].classList.remove("error");
  panel.focus({ preventScroll: false });
}

function saveDraft() {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(Object.fromEntries(IDS.map(id => [id, elements[id].value]))));
    elements["draft-state"].textContent = "Saved in this browser";
  } catch { elements["draft-state"].textContent = "Could not save this draft"; }
}

async function calculateAndRender() {
  saveDraft();
  const points = readPoints();
  const calc = calculate(points);
  lastReceipt = receiptFor(points, calc);
  if (lastReceipt) lastReceipt.receipt_sha256 = await sha256(canonical(lastReceipt));
  render(calc);
}

function setExample(name) {
  const values = name === "changed" ? { ax: 0, ay: 0, bx: 1, by: 0, cx: 1, cy: 2 } : name === "shifted" ? { ax: 7, ay: -3, bx: 8, by: -3, cx: 7, cy: -1 } : { ax: 0, ay: 0, bx: 1, by: 0, cx: 0, cy: 2 };
  for (const id of IDS) elements[id].value = values[id];
  calculateAndRender();
}

async function downloadReceipt() {
  if (!lastReceipt?.receipt_sha256) return;
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(new Blob([JSON.stringify(lastReceipt, null, 2) + "\n"], { type: "application/json" }));
  const p = lastReceipt.input; anchor.download = `mathcase-midpoint-${p.A.join("-")}-${p.B.join("-")}-${p.C.join("-")}.json`; anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
  elements["receipt-status"].textContent = "Saved the compact result receipt with the exact input, source hash, and arithmetic output.";
}

async function applyReceipt(receipt, isCurrent = () => true) {
  if (!receipt || typeof receipt !== "object" ||
      !/^[0-9a-f]{64}$/.test(String(receipt.receipt_sha256 || "").toLowerCase()) ||
      receipt.schema_version !== "mathcase-coordinate-midpoint-receipt-v1" ||
      receipt.checker_version !== CHECKER_VERSION) {
    throw new Error("This is not a recognized MathCase midpoint receipt.");
  }
  if (await sha256(canonical(receipt)) !== String(receipt.receipt_sha256).toLowerCase()) {
    throw new Error("The receipt fingerprint does not match its contents; it may be altered or incomplete.");
  }
  if (!isCurrent()) return;
  if (receipt.theorem?.source_sha256 !== SOURCE_SHA256) throw new Error("This receipt was made by a different theorem source.");
  const coordinates = [receipt.input?.A, receipt.input?.B, receipt.input?.C];
  if (coordinates.some(point => !Array.isArray(point) || point.length !== 2) ||
      coordinates.flat().some(value => !Number.isSafeInteger(value) || value < -LIMIT || value > LIMIT)) {
    throw new Error("The receipt is missing valid integer coordinates.");
  }
  const points = { ax: receipt.input.A[0], ay: receipt.input.A[1], bx: receipt.input.B[0], by: receipt.input.B[1], cx: receipt.input.C[0], cy: receipt.input.C[1] };
  const expected = receiptFor(points, calculate(points));
  if (!expected || canonical(expected) !== canonical(receipt)) throw new Error("The stored result does not match a fresh calculation for its coordinates.");
  for (const id of IDS) elements[id].value = points[id];
  lastReceipt = receipt;
  render(calculate(points), true);
}

async function loadReceipt(file) {
  try {
    await applyReceipt(JSON.parse(await file.text()));
  } catch (error) {
    elements["receipt-status"].textContent = error.message || "The receipt could not be loaded.";
    elements["receipt-status"].classList.add("error");
  }
}

document.getElementById("midpoint-form").addEventListener("submit", event => { event.preventDefault(); calculateAndRender(); });
document.getElementById("download-receipt").addEventListener("click", downloadReceipt);
document.getElementById("load-receipt").addEventListener("click", () => document.getElementById("receipt-file").click());
document.getElementById("receipt-file").addEventListener("change", event => { const file = event.target.files?.[0]; if (file) loadReceipt(file); event.target.value = ""; });
for (const button of document.querySelectorAll("[data-example]")) button.addEventListener("click", () => setExample(button.dataset.example));
for (const id of IDS) elements[id].addEventListener("input", saveDraft);
try {
  const draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null");
  for (const id of IDS) if (typeof draft?.[id] === "string") elements[id].value = draft[id];
} catch { /* Keep the visible worked example when browser storage is unavailable. */ }
calculateAndRender();
async function applyLinkedFragment() {
  const hash = location.hash;
  const requestId = ++fragmentLoadId;
  if (!hash.startsWith(FRAGMENT_PREFIX)) return;
  const isCurrent = () => requestId === fragmentLoadId && location.hash === hash;
  try {
    await applyReceipt(fromFragment(hash), isCurrent);
  } catch (error) {
    if (isCurrent()) {
      elements["receipt-status"].textContent = error.message || "The receipt link could not be loaded.";
      elements["receipt-status"].classList.add("error");
    }
  }
}
void applyLinkedFragment();
window.addEventListener("hashchange", applyLinkedFragment);
