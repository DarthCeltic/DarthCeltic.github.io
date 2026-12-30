(() => {
  "use strict";
  // The board HTML is published from the checker repository. Load the same
  // local page counter as the home page before any legacy link is rewritten.
  if (document.documentElement.hasAttribute?.("data-private-question-page") &&
      !location.search && !location.hash) {
    import("./question-page-view.js").catch(() => {});
  }

  const preferenceKey = "mathcase.board-view.v1";
  const buttons = [...document.querySelectorAll("[data-board-mode]")];

  function showMode(value) {
    const mode = value === "whiteboard" ? "whiteboard" : "chalkboard";
    document.documentElement.dataset.boardView = mode;
    for (const button of buttons) {
      button.setAttribute("aria-pressed", String(button.dataset.boardMode === mode));
    }
  }

  function loadMode() {
    try { return localStorage.getItem(preferenceKey); }
    catch { return null; }
  }

  showMode(loadMode());
  for (const group of document.querySelectorAll("[data-board-view-switch]")) group.hidden = false;
  for (const button of buttons) {
    button.addEventListener("click", () => {
      const mode = button.dataset.boardMode;
      showMode(mode);
      try { localStorage.setItem(preferenceKey, mode); }
      catch { /* The selected view still works without storage. */ }
    });
  }
  window.addEventListener("storage", (event) => {
    if (event.key === preferenceKey || event.key === null) showMode(loadMode());
  });
})();
