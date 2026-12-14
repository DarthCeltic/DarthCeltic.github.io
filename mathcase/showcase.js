// Carry a question between the home page and board without a URL or request body.
(function () {
  "use strict";
  const input = document.getElementById("home-question");
  const button = document.getElementById("home-check-question");
  const status = document.getElementById("home-question-status");
  if (!input || !button || !status) return;
  const examples = [...document.querySelectorAll("[data-home-question]")];
  const key = "mathcase.visitor.pending-question.v1";
  try {
    sessionStorage.setItem(key + ".test", "1");
    sessionStorage.removeItem(key + ".test");
  } catch {
    status.textContent = "This browser cannot carry your question privately. Open the board and type it there.";
    return;
  }
  button.disabled = false;
  function openBoard() {
    const rawQuestion = input.value;
    const question = rawQuestion.trim();
    if (!question || rawQuestion.length > 4000) {
      status.textContent = "Enter a question of up to 4,000 characters.";
      input.focus();
      return;
    }
    try {
      sessionStorage.setItem(key, question);
    } catch {
      status.textContent = "Your question could not be carried privately. It is still here; open the board and copy it there.";
      return;
    }
    window.location.assign(new URL("visitor/#board", window.location.href).href);
  }
  button.addEventListener("click", openBoard);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      openBoard();
    }
  });
  examples.forEach((example) => {
    example.disabled = false;
    example.addEventListener("click", () => {
      input.value = example.dataset.homeQuestion;
      openBoard();
    });
  });
})();

// Turns each result card's three stacked layers (in words, why, Lean) into
// tabs. Without JavaScript every layer stays visible and the tab bar is hidden.
(function () {
  "use strict";

  function setUp(card) {
    var tablist = card.querySelector('[role="tablist"]');
    if (!tablist) return;
    var tabs = Array.prototype.slice.call(tablist.querySelectorAll('[role="tab"]'));
    var panels = tabs.map(function (tab) {
      return document.getElementById(tab.getAttribute("aria-controls"));
    });
    if (panels.some(function (panel) { return !panel; })) return;

    function select(index, focus) {
      tabs.forEach(function (tab, i) {
        var active = i === index;
        tab.setAttribute("aria-selected", active ? "true" : "false");
        tab.tabIndex = active ? 0 : -1;
        panels[i].hidden = !active;
      });
      if (focus) tabs[index].focus();
    }

    tabs.forEach(function (tab, i) {
      tab.addEventListener("click", function () { select(i, false); });
      tab.addEventListener("keydown", function (event) {
        var next = null;
        if (event.key === "ArrowRight") next = (i + 1) % tabs.length;
        else if (event.key === "ArrowLeft") next = (i - 1 + tabs.length) % tabs.length;
        else if (event.key === "Home") next = 0;
        else if (event.key === "End") next = tabs.length - 1;
        if (next !== null) {
          event.preventDefault();
          select(next, true);
        }
      });
    });

    tablist.hidden = false;
    select(0, false);
  }

  function init() {
    Array.prototype.forEach.call(document.querySelectorAll("[data-layers]"), setUp);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();

(() => {
  const panel = document.getElementById("home-continue-work");
  if (!panel) return;
  function refresh() {
    let available = false;
    try {
      const id = localStorage.getItem("mathcase.visitor.v1.last-kept");
      const item = JSON.parse(localStorage.getItem("mathcase.visitor.v1.case." + id));
      available = Boolean(id && item?.id === id && typeof item.statement === "string");
    } catch { /* Temporary visits remain usable when stored work is unavailable. */ }
    panel.hidden = !available;
  }
  refresh();
  window.addEventListener("pageshow", refresh);
  window.addEventListener("storage", refresh);
})();
