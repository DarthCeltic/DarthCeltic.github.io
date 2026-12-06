(function () {
  "use strict";
  const button = document.getElementById("copy-mcp-address");
  const address = document.getElementById("mcp-address");
  const status = document.getElementById("copy-status");
  if (!button || !address || !status) return;

  function legacyCopy(value) {
    const field = document.createElement("textarea");
    field.value = value;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.appendChild(field);
    field.select();
    const copied = document.execCommand("copy");
    field.remove();
    return copied;
  }

  button.addEventListener("click", async function () {
    const value = address.textContent.trim();
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        try {
          await navigator.clipboard.writeText(value);
        } catch (error) {
          if (!legacyCopy(value)) throw error;
        }
      } else if (!legacyCopy(value)) {
        throw new Error("legacy copy unavailable");
      }
      status.textContent = "Copied. Paste it into your chat connector settings.";
    } catch (error) {
      status.textContent = "Copy was blocked. Select the address and copy it manually.";
    }
  });
})();
