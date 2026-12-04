(function () {
  "use strict";

  const byId = (id) => document.getElementById(id);
  const form = byId("consent-form");
  const record = byId("consent-record");
  const status = byId("consent-status");
  const download = byId("download");
  let latest = null;

  function values(text) {
    return String(text || "").split(/[\n,]/).map((value) => value.trim()).filter(Boolean);
  }

  function stable(value) {
    if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
    if (value && typeof value === "object") return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + stable(value[key])).join(",") + "}";
    return JSON.stringify(value);
  }

  async function digest(text) {
    const bytes = new TextEncoder().encode(text);
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  function safeFieldList(list) {
    const seen = new Set();
    for (const item of list) {
      if (/token|secret|password|credential|api[_-]?key/i.test(item)) throw new Error("Name data fields, never a token, password, credential, or API key.");
      if (seen.has(item)) throw new Error("Each data field and OAuth scope must be listed once.");
      seen.add(item);
    }
    return list;
  }

  function jsonDownload() {
    if (!latest) return;
    const blob = new Blob([JSON.stringify(latest, null, 2) + "\n"], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "mathcase-provider-consent-v1.json";
    link.click();
    URL.revokeObjectURL(link.href);
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    download.disabled = true;
    latest = null;
    try {
      const dataFields = safeFieldList(values(byId("data-fields").value));
      const oauthScopes = safeFieldList(values(byId("scopes").value));
      const providerId = byId("provider").value.trim();
      const purpose = byId("purpose").value.trim();
      const maxCost = byId("max-cost").value.trim();
      if (!providerId || !purpose || !dataFields.length || !/^\d+(\.\d{1,8})?$/.test(maxCost)) throw new Error("Enter a provider, purpose, at least one data field, and a nonnegative decimal ceiling.");
      const confirmed = byId("confirm").checked;
      const payload = { allow_network: byId("allow-network").checked, data_fields: dataFields, max_cost_usd: maxCost, oauth_scopes: oauthScopes, provider_id: providerId, purpose, schema: "mathcase-provider-consent-v1", user_confirmed: confirmed };
      const consentId = await digest(stable(payload) + "\n");
      latest = { ...payload, consent_id: consentId, credentials_stored: false, note: "OAuth tokens, API keys, prompts, and provider responses are not stored in this record.", status: confirmed ? "CONSENT_GRANTED" : "PENDING_CONFIRMATION" };
      record.textContent = JSON.stringify(latest, null, 2);
      status.textContent = confirmed ? "CONSENT_GRANTED · review the digest before wiring the adapter." : "PENDING_CONFIRMATION · no route is authorized.";
      download.disabled = false;
    } catch (error) {
      record.textContent = "Your disclosure could not be built.";
      status.textContent = String(error && error.message || error);
    }
  });
  download.addEventListener("click", jsonDownload);
}());
