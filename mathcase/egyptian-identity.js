(() => {
  "use strict";
  const get = (id) => document.getElementById(id);
  const form = get("fraction-form");
  if (!form) return;
  const inputs = ["x", "y", "z"].map((name) => get("fraction-" + name));
  const status = get("fraction-status");
  const link = get("fraction-board-link");
  let revision = 0;
  function revealActivity() {
    if (location.hash === "#fraction-identity") form.closest("details").open = true;
  }
  revealActivity();
  window.addEventListener("hashchange", revealActivity);

  function invalidate() {
    revision++;
    get("fraction-share").hidden = true;
    get("fraction-copy-status").textContent = "";
    status.dataset.state = "";
    status.textContent = "Check these numbers to see the result.";
  }

  async function check() {
    invalidate();
    const version = revision;
    try {
      const result = await MathCaseFractionReceipt.calculate(get("fraction-n").value.trim(), inputs.map((input) => input.value.trim()));
      if (version !== revision) return;
      const matches = result.receipt.verdict === "IDENTITY_VERIFIED";
      status.dataset.state = matches ? "success" : "error";
      status.textContent = matches ? "Exact match. " + result.statement + "."
        : "Does not match. The three terms add up to " + result.sum + ". The target is " + result.target + ".";
      link.href = "visitor/" + MathCaseFractionReceipt.fragment(result.receipt);
      get("fraction-share").hidden = false;
    } catch (error) {
      if (version !== revision) return;
      status.dataset.state = "error";
      status.textContent = error.message;
    }
  }
  form.addEventListener("input", invalidate);
  form.addEventListener("submit", (event) => { event.preventDefault(); void check(); });
  get("fraction-alternative").addEventListener("click", () => {
    get("fraction-n").value = "21";
    ["6", "63", "126"].forEach((value, index) => { inputs[index].value = value; });
    void check();
  });
  get("fraction-copy").addEventListener("click", async () => {
    const version = revision;
    let message;
    try { await navigator.clipboard.writeText(link.href); message = "Receipt link copied."; }
    catch { message = "Use Open on my board, then copy the address from your browser."; }
    if (version === revision) get("fraction-copy-status").textContent = message;
  });
})();
