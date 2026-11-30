(() => {
  "use strict";

  const schema = "mathcase-fraction-identity-v1";
  const prefix = "#fraction-receipt=";
  const decimal = (value) => typeof value === "string" && value === value.trim() && /^[1-9][0-9]{0,79}$/.test(value);

  function fromFragment(hash) {
    if (!hash.startsWith(prefix)) return null;
    const token = hash.slice(prefix.length);
    if (!/^[A-Za-z0-9_-]{1,2048}$/.test(token)) throw new Error("The fraction receipt link is malformed.");
    const bytes = Uint8Array.from(atob(token.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  }

  async function verify(value) {
    if (value?.schema !== schema || !decimal(value.n) ||
        !Array.isArray(value.denominators) || value.denominators.length !== 3 ||
        !value.denominators.every(decimal) ||
        !["IDENTITY_VERIFIED", "IDENTITY_FALSE"].includes(value.verdict) ||
        typeof value.receipt_sha256 !== "string" || !/^[0-9a-f]{64}$/.test(value.receipt_sha256)) {
      throw new Error("The fraction receipt has an unsupported format.");
    }
    const n = BigInt(value.n);
    const [x, y, z] = value.denominators.map(BigInt);
    if (n < 2n || !(x < y && y < z)) throw new Error("The fraction receipt has invalid denominators.");

    const left = 4n * x * y * z;
    const right = n * (x * y + x * z + y * z);
    const verdict = left === right ? "IDENTITY_VERIFIED" : "IDENTITY_FALSE";
    const core = { schema, n: value.n, denominators: [...value.denominators], verdict: value.verdict };
    const bytes = new TextEncoder().encode(JSON.stringify(core));
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const fingerprint = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
    if (fingerprint !== value.receipt_sha256) throw new Error("The fraction receipt fingerprint does not match.");
    if (verdict !== value.verdict) throw new Error("The fraction receipt verdict does not match the calculation.");

    return {
      receipt: { ...core, receipt_sha256: fingerprint },
      statement: "4/" + n + " = 1/" + x + " + 1/" + y + " + 1/" + z,
      left: left.toString(),
      right: right.toString(),
    };
  }

  const api = { fromFragment, verify };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.MathCaseFractionReceipt = api;
})();
