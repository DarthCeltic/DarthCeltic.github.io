(() => {
  "use strict";

  // Pages opt in by loading this file. Local previews and copies on other hosts are never counted.
  if (location.origin !== "https://darthceltic.github.io") return;

  const doNotTrack = [navigator.doNotTrack, window.doNotTrack, navigator.msDoNotTrack];
  if (navigator.globalPrivacyControl || doNotTrack.some(value => value === "1" || value === "yes")) return;

  const beacon = document.createElement("script");
  beacon.src = "https://static.cloudflareinsights.com/beacon.min.js";
  beacon.referrerPolicy = "no-referrer";
  beacon.dataset.cfBeacon = JSON.stringify({ token: "020374c7fdda4f7e931969093a845694", spa: false });
  document.head.appendChild(beacon);
})();
