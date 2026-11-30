/* Open the judge guide when a navigation link targets its fragment. */
(() => {
  "use strict";

  const openJudgeGuide = () => {
    if (window.location.hash !== "#judge-guide" && window.location.hash !== "#hero-title") return;
    const guide = document.getElementById("judge-guide");
    if (!guide) return;
    guide.open = true;
    requestAnimationFrame(() => guide.scrollIntoView({ block: "start", behavior: "auto" }));
  };

  addEventListener("hashchange", openJudgeGuide);
  openJudgeGuide();
})();
