(() => {
  "use strict";

  const schema = "mathcase-fraction-identity-v1";
  const prefix = "#fraction-receipt=";
  const decimal = (value) => typeof value === "string" && value === value.trim() && /^[1-9][0-9]{0,79}$/.test(value);
  const receiptError = (message) => {
    const error = new Error(message);
    error.userMessage = true;
    return error;
  };

  function fromFragment(hash) {
    if (!hash.startsWith(prefix)) return null;
    const token = hash.slice(prefix.length);
    if (!/^[A-Za-z0-9_-]{1,2048}$/.test(token)) throw receiptError("The fraction receipt link is malformed.");
    try {
      const bytes = Uint8Array.from(atob(token.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch {
      throw receiptError("The fraction receipt link is malformed.");
    }
  }

  function reduced(numerator, denominator) {
    let a = numerator, b = denominator;
    while (b) [a, b] = [b, a % b];
    const bottom = denominator / a;
    return bottom === 1n ? String(numerator / a) : (numerator / a) + "/" + bottom;
  }

  async function fingerprint(core) {
    const bytes = new TextEncoder().encode(JSON.stringify(core));
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  async function calculate(nText, denominators) {
    if (!decimal(nText) || BigInt(nText) < 2n) throw receiptError("Use a whole number of at least 2 for n (up to 80 digits).");
    if (!Array.isArray(denominators) || denominators.length !== 3 || !denominators.every(decimal)) {
      throw receiptError("Enter three positive whole denominators (up to 80 digits each, without leading zeros).");
    }
    const [x, y, z] = denominators.map(BigInt).sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
    if (x === y || y === z) throw receiptError("The three denominators must be different.");
    const n = BigInt(nText), product = x * y * z, sumTop = x * y + x * z + y * z;
    const left = 4n * product, right = n * sumTop;
    const verdict = left === right ? "IDENTITY_VERIFIED" : "IDENTITY_FALSE";
    const core = { schema, n: nText, denominators: [String(x), String(y), String(z)], verdict };
    return {
      receipt: { ...core, receipt_sha256: await fingerprint(core) },
      statement: "4/" + n + " = 1/" + x + " + 1/" + y + " + 1/" + z,
      left: String(left), right: String(right), target: reduced(4n, n), sum: reduced(sumTop, product)
    };
  }

  function fragment(receipt) {
    const encoded = btoa(JSON.stringify(receipt)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
    return prefix + encoded;
  }

  async function verify(value) {
    if (value?.schema !== schema || !decimal(value.n) ||
        !Array.isArray(value.denominators) || value.denominators.length !== 3 ||
        !value.denominators.every(decimal) ||
        !["IDENTITY_VERIFIED", "IDENTITY_FALSE"].includes(value.verdict) ||
        typeof value.receipt_sha256 !== "string" || !/^[0-9a-f]{64}$/.test(value.receipt_sha256)) {
      throw receiptError("The fraction receipt has an unsupported format.");
    }
    const [x, y, z] = value.denominators.map(BigInt);
    if (!(x < y && y < z)) throw receiptError("The fraction receipt has invalid denominators.");
    const core = { schema, n: value.n, denominators: value.denominators, verdict: value.verdict };
    if (await fingerprint(core) !== value.receipt_sha256) throw receiptError("The fraction receipt fingerprint does not match.");
    const result = await calculate(value.n, value.denominators);
    if (result.receipt.verdict !== value.verdict) throw receiptError("The fraction receipt verdict does not match the calculation.");
    return result;
  }

  const api = { fromFragment, fragment, calculate, verify };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.MathCaseFractionReceipt = api;
})();
