(() => {
  "use strict";

  // Only count direct openings. Never pass an address, page title, referrer,
  // form value or stored question to an external analytics script.
  const hostname = "darthceltic.github.io";
  const origin = "https://" + hostname;
  const url = ["/mathcase/", "/mathcase/visitor/"].find(path =>
    location.href === origin + path || location.href === origin + path + "index.html"
  );
  if (!url || !document.documentElement.hasAttribute("data-private-question-page")) return;
  const signals = [navigator.doNotTrack, window.doNotTrack, navigator.msDoNotTrack];
  if (navigator.globalPrivacyControl || signals.some(value => value === "1" || value === "yes")) return;

  // A page view uses an unnamed event. A blocked request must never affect the board.
  fetch("https://gateway.umami.is/api/send", {
    method: "POST",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      type: "event",
      payload: { website: "f2aec7ce-4eb8-401f-857f-65e0289bf72a", hostname, url },
    }),
  }).catch(() => {});
})();
