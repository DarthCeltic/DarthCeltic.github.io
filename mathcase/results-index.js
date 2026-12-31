(function () {
  "use strict";

  const building = typeof window === "undefined";
  const fs = building ? require("node:fs") : null;
  const path = building ? require("node:path") : null;
  const dataPath = building ? path.join(__dirname, "results-index-data.js") : null;
  const payload = building
    ? JSON.parse(fs.readFileSync(dataPath, "utf8").match(/window\.MATHCASE_RESULTS_DATA\s*=\s*([\s\S]*);\s*$/)[1])
    : window.MATHCASE_RESULTS_DATA;
  if (!payload || !Array.isArray(payload.records)) return;

  const records = payload.records;
  const featured = records.filter((record) => record.featured);
  const featuredIds = new Set(featured.map((record) => record.id));
  const topicOrder = [
    ["rule30", "Rule 30"],
    ["ising", "Ising"],
    ["collatz", "Collatz"],
    ["egyptian", "Erdős–Straus & Egyptian fractions"],
    ["weak-schur-ramsey", "Weak Schur & Ramsey"],
    ["c7", "C7"],
    ["tooling-replays", "Tooling & replays"],
  ];
  const statusOrder = [
    "Lean proof",
    "Exhaustive finite check",
    "Bounded search",
    "Independent replay",
    "Paper, explainer or source check",
    "Failure preserved",
  ];
  const seriesLabels = {
    "prime-count-replays": "Prime-count replays of one criterion",
    "ising-width-series": "Ising width series",
  };
  const seriesFaces = {
    "prime-count-replays": "Largest run: 1,000,000 primes",
    "ising-width-series": "Four linked width replays",
  };

  const byId = (id) => document.getElementById(id);
  const escapeHtml = (value) => String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
  const oneLinkHtml = (link) => `<a class="result-link" href="${escapeHtml(link.href)}">${escapeHtml(link.linkText.replace(/\s*↗\s*$/, ""))}</a>`;
  const linkHtml = (record) => [record, ...(record.links || [])].map(oneLinkHtml).join(" · ");
  const displayTitle = (record) => record.displayTitle || record.title;
  const recordNotes = (record) => [
    ...(record.displayTitle && record.displayTitle !== record.title ? [`Record: ${record.title}`] : []),
    ...(record.notes || []),
  ];
  const recordCount = (count) => `${count} ${count === 1 ? "record" : "records"}`;
  const normalizedSearch = (value) => String(value).normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const searchText = (record) => normalizedSearch([
    record.id, record.title, record.displayTitle || "", record.scope, record.topicLabel,
    record.status, record.linkText, record.href, ...(record.aliases || []), ...(record.notes || []),
    ...(record.links || []).flatMap((link) => [link.linkText, link.href]),
  ].join(" "));
  const statusClass = (status) => status.toLowerCase().replace(/[^a-z0-9]+/g, "-");

  function cardHtml(record) {
    const notes = recordNotes(record).map((note) => `<p class="result-note">${escapeHtml(note)}</p>`).join("");
    return `<article class="result-card" id="${escapeHtml(record.id)}" data-topic="${escapeHtml(record.topic)}" data-status="${escapeHtml(record.status)}" data-search="${escapeHtml([record.title, record.scope, record.topicLabel, record.status, record.linkText].join(" ").toLowerCase())}">
      <div class="result-card-top"><span class="result-topic">${escapeHtml(record.topicLabel)}</span><span class="result-status ${statusClass(record.status)}">${escapeHtml(record.status)}</span></div>
      <h3>${escapeHtml(displayTitle(record))}</h3>
      <p class="result-scope">${escapeHtml(record.scope)}</p>
      ${notes}
      <div class="result-card-footer">${linkHtml(record)}</div>
    </article>`;
  }

  function seriesHtml(seriesId, seriesRecords) {
    const representative = seriesRecords[seriesRecords.length - 1];
    const status = seriesRecords.every((record) => record.status === seriesRecords[0].status)
      ? seriesRecords[0].status
      : "Independent replay";
    const entries = seriesRecords.map((record) => `<article class="series-entry" id="${escapeHtml(record.id)}" data-search="${escapeHtml([record.title, record.scope].join(" ").toLowerCase())}"><h4>${escapeHtml(displayTitle(record))}</h4><p>${escapeHtml(record.scope)}</p>${(record.notes || []).map((note) => `<p>${escapeHtml(note)}</p>`).join("")}<p>${linkHtml(record)}</p></article>`).join("");
    return `<article class="result-card result-series" id="${escapeHtml(seriesId)}" data-topic="${escapeHtml(representative.topic)}" data-status="${escapeHtml(status)}" data-search="${escapeHtml(seriesRecords.map((record) => [record.title, record.scope].join(" ")).join(" ").toLowerCase())}">
      <div class="result-card-top"><span class="result-topic">${escapeHtml(representative.topicLabel)}</span><span class="result-status ${statusClass(status)}">${escapeHtml(status)}</span></div>
      <h3>${escapeHtml(seriesLabels[seriesId])}</h3>
      <p class="result-scope">${escapeHtml(representative.scope)}</p>
      <p class="result-series-count">${seriesRecords.length} linked records · ${escapeHtml(seriesFaces[seriesId] || "See every linked record")}</p>
      <details><summary>Show every linked record</summary><div class="series-entries">${entries}</div></details>
    </article>`;
  }

  function cardsHtml(list) {
    const output = [];
    const seenSeries = new Set();
    for (const record of list) {
      if (record.series) {
        if (seenSeries.has(record.series)) continue;
        seenSeries.add(record.series);
        output.push(seriesHtml(record.series, list.filter((candidate) => candidate.series === record.series)));
      } else {
        output.push(cardHtml(record));
      }
    }
    return output.join("");
  }

  function fallbackHtml() {
    return `<div class="results-nojs"><p class="results-nojs-note">JavaScript is off, so the records are shown as a plain grouped list.</p>${topicOrder.map(([topic, label]) => {
      const group = records.filter((record) => record.topic === topic);
      return `<details open class="results-fallback-group"><summary>${escapeHtml(label)} <span>${recordCount(group.length)}</span></summary><div class="results-fallback-grid">${group.map((record) => `<article id="${escapeHtml(record.id)}"><h3>${escapeHtml(displayTitle(record))}</h3><p>${escapeHtml(record.scope)}</p>${recordNotes(record).map((note) => `<p>${escapeHtml(note)}</p>`).join("")}<p>${linkHtml(record)}</p></article>`).join("")}</div></details>`;
    }).join("\n")}</div>`;
  }

  if (building) {
    const pagePath = path.join(__dirname, "results-index.html");
    const page = fs.readFileSync(pagePath, "utf8");
    const expected = page.replace(/<noscript>[\s\S]*?<\/noscript>/, `<noscript>\n${fallbackHtml()}\n      </noscript>`);
    if (process.argv.includes("--check")) {
      if (page !== expected) throw new Error("Results fallback differs from results-index-data.js; run node mathcase/results-index.js");
      console.log(`PASS_RESULTS_FALLBACK ${recordCount(records.length)}`);
    } else {
      fs.writeFileSync(pagePath, expected, "utf8");
      console.log(`WROTE_RESULTS_FALLBACK ${recordCount(records.length)}`);
    }
    return;
  }

  function updateStats() {
    const counts = {
      records: records.length,
      lean: records.filter((record) => record.status === "Lean proof").length,
      exhaustive: records.filter((record) => record.status === "Exhaustive finite check").length,
      failures: records.filter((record) => record.status === "Failure preserved").length,
    };
    for (const [name, value] of Object.entries(counts)) {
      const target = document.querySelector(`[data-stat="${name}"]`);
      if (target) target.textContent = value.toLocaleString("en-US");
    }
  }

  function matchingRecords(query, topic, status) {
    const needle = normalizedSearch(query);
    return records.filter((record) => {
      if (topic !== "all" && record.topic !== topic) return false;
      if (status !== "all" && record.status !== status) return false;
      if (!needle) return true;
      return searchText(record).includes(needle);
    });
  }

  function renderGroups(query, topic, status) {
    const host = byId("results-groups");
    if (!host) return;
    const allMatches = matchingRecords(query, topic, status);
    const matches = allMatches.filter((record) => !featuredIds.has(record.id));
    const filtersActive = Boolean(query.trim()) || topic !== "all" || status !== "all";
    const fragments = [];
    for (const [topicId, label] of topicOrder) {
      const group = matches.filter((record) => record.topic === topicId);
      if (!group.length) continue;
      // Featured records are shown above the groups; count them here so the groups add up to the headline total.
      const featuredAbove = allMatches.filter((record) => record.topic === topicId && featuredIds.has(record.id)).length;
      const countLabel = recordCount(group.length + featuredAbove) + (featuredAbove ? ` · ${featuredAbove} featured above` : "");
      fragments.push(`<details class="result-group"${filtersActive ? " open" : ""}><summary><span>${escapeHtml(label)}</span><span class="result-count">${countLabel}</span></summary><div class="result-grid">${cardsHtml(group)}</div></details>`);
    }
    if (fragments.length) host.innerHTML = fragments.join("");
    else if (allMatches.length && allMatches.every((record) => featuredIds.has(record.id))) host.innerHTML = `<p class="results-empty">The matching featured result is shown above.</p>`;
    else host.innerHTML = `<p class="results-empty">No records match that search. Try a topic or status filter.</p>`;
  }

  function renderFeatured(query, topic, status) {
    const host = byId("featured-results");
    if (!host) return;
    const matches = matchingRecords(query || "", topic || "all", status || "all").filter((record) => featuredIds.has(record.id));
    host.innerHTML = matches.length ? matches.map((record) => `<article class="featured-card" id="featured-${escapeHtml(record.id)}"><p class="result-topic">Featured · ${escapeHtml(record.topicLabel)}</p><h3>${escapeHtml(displayTitle(record))}</h3><p>${escapeHtml(record.scope)}</p><strong>${escapeHtml(record.key || "Linked evidence")}</strong><p>${linkHtml(record)}</p></article>`).join("") : `<p class="results-empty">No featured records match these filters.</p>`;
  }

  function renderStatusGuide() {
    const host = byId("status-guide");
    if (!host) return;
    const definitions = payload.statusDefinitions || {};
    host.innerHTML = `<details><summary>What the labels mean</summary><div class="status-guide-body"><p>These labels were assigned for this index from each record's own description. They are not a new review of the mathematics.</p>${Object.entries(definitions).map(([label, meaning]) => `<p><strong>${escapeHtml(label)}:</strong> ${escapeHtml(meaning)}</p>`).join("")}</div></details>`;
  }

  function addFilters() {
    const topicHost = byId("topic-filters");
    const statusHost = byId("status-filters");
    const search = byId("results-search");
    let activeTopic = "all";
    let activeStatus = "all";
    const render = () => {
      const query = search ? search.value : "";
      renderFeatured(query, activeTopic, activeStatus);
      renderGroups(query, activeTopic, activeStatus);
      document.querySelectorAll("[data-filter-topic], [data-filter-status]").forEach((button) => {
        const active = button.dataset.filterTopic === activeTopic || button.dataset.filterStatus === activeStatus;
        button.classList.toggle("is-active", active);
        button.setAttribute("aria-pressed", active ? "true" : "false");
      });
    };
    if (topicHost) {
      topicHost.innerHTML = [["all", "All topics"], ...topicOrder].map(([id, label]) => `<button type="button" class="filter-chip${id === "all" ? " is-active" : ""}" data-filter-topic="${escapeHtml(id)}" aria-pressed="${id === "all" ? "true" : "false"}">${escapeHtml(label)}</button>`).join("");
      topicHost.addEventListener("click", (event) => { const button = event.target.closest("button[data-filter-topic]"); if (button) { activeTopic = button.dataset.filterTopic; render(); } });
    }
    if (statusHost) {
      statusHost.innerHTML = [["all", "All statuses"], ...statusOrder.filter((item) => records.some((record) => record.status === item)).map((item) => [item, item])].map(([id, label]) => `<button type="button" class="filter-chip${id === "all" ? " is-active" : ""}" data-filter-status="${escapeHtml(id)}" aria-pressed="${id === "all" ? "true" : "false"}">${escapeHtml(label)}</button>`).join("");
      statusHost.addEventListener("click", (event) => { const button = event.target.closest("button[data-filter-status]"); if (button) { activeStatus = button.dataset.filterStatus; render(); } });
    }
    if (search) search.addEventListener("input", render);
    render();
  }

  updateStats();
  renderStatusGuide();
  addFilters();
})();
