(() => {
  "use strict";

  // Question-entry pages do not load counters, even when opened from an old
  // question-bearing address. Other pages keep their existing opt-in behavior.
  if (document.documentElement?.hasAttribute("data-private-question-page")) return;

  // Pages opt in by loading this file. Local previews and copies on other hosts are never counted.
  if (location.origin !== "https://darthceltic.github.io") return;

  const doNotTrack = [navigator.doNotTrack, window.doNotTrack, navigator.msDoNotTrack];
  if (navigator.globalPrivacyControl || doNotTrack.some(value => value === "1" || value === "yes")) return;

  const beacon = document.createElement("script");
  beacon.src = "https://static.cloudflareinsights.com/beacon.min.js";
  beacon.referrerPolicy = "no-referrer";
  beacon.dataset.cfBeacon = JSON.stringify({ token: "020374c7fdda4f7e931969093a845694", spa: false });
  document.head.appendChild(beacon);

  // The second counter gets the page path only: no query, no fragment and no page title,
  // so text typed on a board or carried in a share link is never part of a count.
  const pathOnly = value => typeof value === "string" ? value.split("#")[0].split("?")[0] : value;
  window.mathcasePageViewFilter = (type, payload) => {
    if (!payload || typeof payload !== "object") return payload;
    const cleaned = { ...payload, url: pathOnly(payload.url), referrer: pathOnly(payload.referrer) };
    delete cleaned.title;
    return cleaned;
  };

  const counter = document.createElement("script");
  counter.src = "https://cloud.umami.is/script.js";
  counter.defer = true;
  counter.dataset.websiteId = "f2aec7ce-4eb8-401f-857f-65e0289bf72a";
  counter.dataset.domains = "darthceltic.github.io";
  counter.dataset.doNotTrack = "true";
  counter.dataset.excludeSearch = "true";
  counter.dataset.excludeHash = "true";
  counter.dataset.beforeSend = "mathcasePageViewFilter";
  document.head.appendChild(counter);
})();
