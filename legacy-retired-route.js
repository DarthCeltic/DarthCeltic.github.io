"use strict";
(() => {
  const retired = new Set([
    "/week3-git-lab/", "/week3-git-lab/index.html",
    "/python-text-calculator/", "/python-text-calculator/index.html",
    "/linux_mint_test/", "/linux_mint_test/index.html"
  ]);
  if (!retired.has(window.location.pathname)) return;
  const target = new URL("/", window.location.origin);
  target.search = window.location.search;
  target.hash = window.location.hash;
  window.location.replace(target.href);
})();
