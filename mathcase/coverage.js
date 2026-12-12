(function () {
  "use strict";

  const search = document.getElementById("coverage-search");
  const state = document.getElementById("coverage-state");
  const count = document.getElementById("coverage-count");
  const tools = document.querySelector("[data-coverage-tools]");
  const groups = Array.from(document.querySelectorAll("[data-coverage-group]"));
  if (!search || !state || !count || !tools) return;

  function filter() {
    const query = search.value.trim().toLowerCase();
    let visible = 0;
    for (const group of groups) {
      let groupVisible = 0;
      for (const card of group.querySelectorAll("[data-coverage-card]")) {
        card.hidden = !((state.value === "all" || card.dataset.state === state.value)
          && (!query || card.dataset.search.includes(query)));
        if (!card.hidden) groupVisible += 1;
      }
      group.hidden = groupVisible === 0;
      const groupCount = group.querySelector("[data-coverage-group-count]");
      if (groupCount) groupCount.textContent = `${groupVisible} ${groupVisible === 1 ? "kind" : "kinds"}`;
      if (query || state.value !== "all") group.open = groupVisible > 0;
      visible += groupVisible;
    }
    count.textContent = visible ? `${visible} ${visible === 1 ? "kind matches" : "kinds match"}. Open a method for its limits.`
      : "No matching kind. Try a broader word or choose All kinds.";
  }
  tools.hidden = false;
  search.addEventListener("input", filter);
  state.addEventListener("change", filter);
  filter();
})();
