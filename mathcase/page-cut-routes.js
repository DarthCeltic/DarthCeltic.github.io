"use strict";

(() => {
  const origin = window.location.origin;
  const path = window.location.pathname;
  const fragment = window.location.hash.slice(1);
  const routes = {
    "/mathcase/work.html": { "": "/mathcase/results-index.html" },
    "/mathcase/cases.html": { "": "/mathcase/results-index.html" },
    "/mathcase/subjects/": { "": "/mathcase/subjects/archive.html" },
    "/mathcase/subjects/index.html": { "": "/mathcase/subjects/archive.html" },
    "/mathcase/collatz.html": { "": "/mathcase/results-index.html" },
    "/mathcase/frontier.html": { "": "/mathcase/results-index.html" },
    "/mathcase/timeline.html": { "": "/mathcase/results-index.html#recent-title" },
    "/mathcase/explore.html": { "": "/mathcase/explore-archive.html" }
  };
  const exact = {
    "/mathcase/index.html": {
      results: "/mathcase/results-index.html#recent-title",
      "research-heading": "/mathcase/results-index.html#recent-title",
      "browse-title": "/mathcase/results-index.html#recent-title",
      "limits-heading": "/mathcase/roadmap.html#roadmap-title",
      "trust-heading": "/mathcase/results-index.html#limits",
      replay: "/mathcase/replay.html#replay-title",
      "replay-heading": "/mathcase/replay.html#replay-title",
      "try-math": "/mathcase/tools.html#triangle-game-title",
      "puzzle-title": "/mathcase/tools.html#triangle-game-title",
      "triangle-help": "/mathcase/tools.html#triangle-help",
      "triangle-graph": "/mathcase/tools.html#triangle-graph",
      "triangle-lines": "/mathcase/tools.html#triangle-lines",
      "triangle-highlight": "/mathcase/tools.html#triangle-highlight",
      "triangle-vertices": "/mathcase/tools.html#triangle-vertices",
      "triangle-check": "/mathcase/tools.html#triangle-check",
      "triangle-sample": "/mathcase/tools.html#triangle-sample",
      "triangle-status": "/mathcase/tools.html#triangle-status",
      "triangle-edges": "/mathcase/tools.html#triangle-edges"
    },
    "/mathcase/work.html": {
      "work-title": "/mathcase/results-index.html#results-title",
      "m31-step34-crlf-binding": "/mathcase/work-archive.html#m31-step34-crlf-binding",
      "collatz-main-title": "/mathcase/work-archive.html#collatz-main-title",
      "collatz-13-of-22-title": "/mathcase/work-archive.html#collatz-13-of-22-title",
      "collatz-17-of-27-title": "/mathcase/work-archive.html#collatz-17-of-27-title",
      "collatz-public-title": "/mathcase/work-archive.html#collatz-public-title",
      "affine-families-title": "/mathcase/work-archive.html#affine-families-title",
      "collatz-coverage-title": "/mathcase/work-archive.html#collatz-coverage-title",
      "collatz-shared-structure-title": "/mathcase/work-archive.html#collatz-shared-structure-title",
      "m31-bound-title": "/mathcase/work-archive.html#m31-bound-title",
      "geometry-midpoint-title": "/mathcase/visitor/midpoint.html#midpoint-title",
      "ramsey66-status": "/mathcase/work-archive.html#ramsey66-status",
      "ramsey66-result": "/mathcase/work-archive.html#ramsey66-result",
      "ising-counts-title": "/mathcase/results-index.html#ising-counts",
      "ising-square-grid-comparison": "/mathcase/results-index.html#ising-counts",
      "library-title": "/mathcase/knowledge-graph.html#library-title",
      "reproduction-title": "/mathcase/results-index.html#update-m20-clean-stranger",
      failures: "/mathcase/work-archive.html#failures",
      "failures-title": "/mathcase/work-archive.html#failures",
      "proof-workbench": "/mathcase/reader.html?scope=public#case/hero-prime-divisibility-r1",
      "proof-workbench-title": "/mathcase/reader.html?scope=public#case/hero-prime-divisibility-r1",
      "collatz-main": "/mathcase/results-index.html#collatz-listed-families",
      "collatz-13-of-22": "/mathcase/results-index.html#update-collatz-13-of-22",
      "collatz-17-of-27": "/mathcase/results-index.html#collatz-at-most-seventeen-27",
      "collatz-public": "/mathcase/results-index.html#collatz-public",
      "affine-families": "/mathcase/results-index.html#collatz-listed-families",
      "collatz-coverage": "/mathcase/results-index.html#update-collatz-finite-controls",
      "collatz-shared-structure": "/mathcase/results-index.html#collatz-twelve-of-twenty",
      "m31-bound": "/mathcase/results-index.html#collatz-m31-lift",
      "geometry-midpoint": "/mathcase/visitor/midpoint.html#midpoint-title",
      "egyptian-minimax": "/mathcase/results-index.html#update-egyptian-minimax",
      "ising-counts": "/mathcase/results-index.html#result-periodic-square-lattice-ising-counts",
      reproduction: "/mathcase/results-index.html#update-m20-clean-stranger",
      limits: "/mathcase/roadmap.html#roadmap-items-title",
      failures: "/mathcase/roadmap.html#roadmap-items-title"
    },
    "/mathcase/cases.html": {
      "case-index-title": "/mathcase/results-index.html#results-title",
      "subject-primes": "/mathcase/reader.html?scope=public#case/hero-prime-divisibility-r1",
      "matrix-multiplication": "/mathcase/results-index.html#update-matrix",
      "cubic-archive-title": "/mathcase/results-index.html#cubic-archive-title",
      "full-records": "/mathcase/api/#public-data",
      "local-launcher": "/mathcase/api/#public-data",
      "local-launcher-title": "/mathcase/api/#public-data",
      "prime-divisibility": "/mathcase/reader.html?scope=public#case/hero-prime-divisibility-r1",
      counterexample: "/mathcase/reader.html?scope=public#case/hero-composite-counterexample-r1",
      "sqrt2-child": "/mathcase/cases-archive.html#sqrt2-child",
      "ising-3x3-fixed-up": "/mathcase/results-index.html#update-ising-3x3",
      "collatz-twelve-of-twenty": "/mathcase/results-index.html#collatz-twelve-of-twenty",
      "collatz-at-most-twelve": "/mathcase/results-index.html#collatz-at-most-twelve",
      "collatz-at-most-thirteen": "/mathcase/results-index.html#collatz-at-most-thirteen",
      "collatz-at-most-thirteen-22": "/mathcase/results-index.html#update-collatz-13-of-22",
      "collatz-at-most-seventeen-27": "/mathcase/results-index.html#collatz-at-most-seventeen-27",
      "collatz-parity-envelope-23-14": "/mathcase/results-index.html#update-collatz-23-14",
      "collatz-finite-controls": "/mathcase/results-index.html#update-collatz-finite-controls",
      "collatz-listed-families": "/mathcase/results-index.html#collatz-listed-families",
      "collatz-m31-lift": "/mathcase/results-index.html#collatz-m31-lift",
      "transfer-pilot": "/mathcase/about.html#transfer-pilot",
      ramsey: "/mathcase/results-index.html#ramsey",
      ramsey66: "/mathcase/results-index.html#update-r66",
      "erdos-straus": "/mathcase/results-index.html#update-egyptian-theorem39-1000000",
      "riemann-source-audit": "/mathcase/results-index.html#update-riemann",
      "vp-vnp": "/mathcase/results-index.html#update-vp-vnp",
      "own-claim": "/mathcase/visitor/#board",
      subjects: "/mathcase/results-index.html#recent-title",
      "five-levels": "/mathcase/reader.html#intro-title",
      "level-reader-title": "/mathcase/reader.html#intro-title",
      "subject-graphs": "/mathcase/results-index.html#update-r66",
      "subject-collatz": "/mathcase/results-index.html#recent-title",
      "subject-fractions": "/mathcase/results-index.html#update-egyptian-theorem39-1000000",
      "subject-ising": "/mathcase/results-index.html#update-ising-3x3",
      "subject-colorings": "/mathcase/results-index.html#update-ws-radius-three",
      "subject-matrix": "/mathcase/results-index.html#update-matrix",
      "subject-vp-vnp": "/mathcase/results-index.html#update-vp-vnp",
      "subject-analysis": "/mathcase/results-index.html#recent-title",
      "subject-lists": "/mathcase/results-index.html#recent-title",
      "cubic-archive": "/mathcase/results-index.html#recent-title",
      "full-records": "/mathcase/api/#public-data",
      "local-launcher": "/mathcase/api/#public-data"
    },
    "/mathcase/collatz.html": {
      "collatz-title": "/mathcase/results-index.html#results-title",
      "exact-statement": "/mathcase/results-index.html#collatz-listed-families",
      "statement-title": "/mathcase/results-index.html#collatz-listed-families",
      "at-most-fourteen-of-twenty-three": "/mathcase/results-index.html#update-collatz-23-14",
      "at-most-fourteen-23-title": "/mathcase/results-index.html#update-collatz-23-14",
      "at-most-twelve-of-twenty": "/mathcase/results-index.html#collatz-at-most-twelve",
      "at-most-twelve-title": "/mathcase/results-index.html#collatz-at-most-twelve",
      "at-most-thirteen-of-twenty-one": "/mathcase/results-index.html#collatz-at-most-thirteen",
      "at-most-thirteen-title": "/mathcase/results-index.html#collatz-at-most-thirteen",
      "at-most-thirteen-of-twenty-two": "/mathcase/results-index.html#update-collatz-13-of-22",
      "at-most-thirteen-22-title": "/mathcase/results-index.html#update-collatz-13-of-22",
      "at-most-seventeen-of-twenty-seven": "/mathcase/results-index.html#collatz-at-most-seventeen-27",
      "at-most-seventeen-27-title": "/mathcase/results-index.html#collatz-at-most-seventeen-27",
      "replay-evidence": "/mathcase/replay.html#replay-title",
      "replay-evidence-title": "/mathcase/replay.html#replay-title",
      "basis-status": "/mathcase/roadmap.html#collatz-basis",
      "basis-status-title": "/mathcase/roadmap.html#collatz-basis",
      "other-checks": "/mathcase/tools.html#collatz-tool",
      "other-checks-title": "/mathcase/tools.html#collatz-tool"
    },
    "/mathcase/frontier.html": {
      "frontier-title": "/mathcase/results-index.html#results-title",
      "vdw-2-7": "/mathcase/results-index.html#vdw-2-7",
      "vdw-5-3": "/mathcase/results-index.html#vdw-5-3",
      "ws-5": "/mathcase/results-index.html#ws-5",
      "ramsey-3-3-3-3": "/mathcase/results-index.html#ramsey-3-3-3-3",
      "ramsey-6-6": "/mathcase/roadmap.html#ramsey-6-6",
      "egyptian-28k-21": "/mathcase/results-index.html#egyptian-28k-21",
      "c7-five": "/mathcase/results-index.html#update-c7-368-search",
      "ising-3x3": "/mathcase/results-index.html#update-ising-3x3",
      "frontier-replay-title": "/mathcase/roadmap.html#roadmap-items-title"
    },
    "/mathcase/results-index.html": {
      "ising-counts": "/mathcase/results-index.html#ising-counts",
      results: "/mathcase/results-index.html#recent-title",
      "results-by-subject-title": "/mathcase/results-index.html#recent-title",
      catalog: "/mathcase/api/#public-data",
      "catalog-title": "/mathcase/api/#public-data",
      "research-checks": "/mathcase/results-index.html#recent-title",
      "research-checks-title": "/mathcase/results-index.html#recent-title",
      "prime-envelope-checker": "/mathcase/results-index-archive.html#prime-envelope-checker",
      "envelope-form": "/mathcase/results-index-archive.html#envelope-form",
      "envelope-prime": "/mathcase/results-index-archive.html#envelope-prime",
      "envelope-s": "/mathcase/results-index-archive.html#envelope-s",
      "envelope-window": "/mathcase/results-index-archive.html#envelope-window",
      "envelope-check": "/mathcase/results-index-archive.html#envelope-check",
      "envelope-status": "/mathcase/results-index-archive.html#envelope-status",
      "envelope-result": "/mathcase/results-index-archive.html#envelope-result"
    }
  };
  const workArchive = new Set([
    "collatz-23-of-14", "collatz-23-of-14-title", "step-options", "example-path",
    "example-meaning", "step-fallback", "collatz-main", "coefficient-audit",
    "coefficient-title", "coefficient-form", "coefficient-pair", "coefficient-k",
    "coefficient-run", "coefficient-status", "coefficient-result", "egyptian",
    "egyptian-title", "shift7-identity", "shift7-form", "shift7-parameter",
    "shift7-status", "shift7-result", "ramsey", "ramsey-title", "ramsey-verify",
    "ramsey-status", "ramsey-result", "ramsey-r66", "ramsey-r66-title",
    "ramsey66-inspect-form", "ramsey66-vertex", "ramsey66-inspect", "proof-workbench",
    "proof-workbench-title", "knowledge-graph", "knowledge-graph-title", "public-graph-form",
    "public-graph-query", "public-graph-load", "public-graph-submit", "public-graph-status",
    "public-graph-results"
  ]);
  const collatzArchive = new Set([
    "twelve-of-twenty", "twelve-title", "twelve-form", "twelve-start", "twelve-hint",
    "twelve-result", "coefficient-check", "coefficient-title", "coefficient-form",
    "coefficient-pair", "coefficient-k", "coefficient-run", "coefficient-status",
    "coefficient-result", "coefficient-proof", "coefficient-proof-title"
  ]);
  let destination = null;
  const mapping = routes[path];
  if (mapping) destination = mapping[fragment || ""] || mapping[""];
  if (path === "/mathcase/work.html" && fragment && workArchive.has(fragment)) {
    destination = "/mathcase/work-archive.html#" + encodeURIComponent(fragment);
  }
  if (path === "/mathcase/collatz.html" && fragment && collatzArchive.has(fragment)) {
    destination = "/mathcase/collatz-archive.html#" + encodeURIComponent(fragment);
  }
  if (exact[path] && fragment && exact[path][fragment]) destination = exact[path][fragment];
  if (path === "/mathcase/sitemap.xml") return;
  if ((path === "/mathcase/" || path === "/mathcase/index.html") && fragment && !document.getElementById(fragment) && !destination) {
    destination = "/mathcase/home-archive.html#" + encodeURIComponent(fragment);
  }
  if (!destination) return;
  const target = new URL(destination, origin);
  const incoming = new URLSearchParams(window.location.search);
  const params = new URLSearchParams(target.search);
  for (const [key, value] of incoming) params.set(key, value);
  target.search = params.toString();
  if (!target.hash && window.location.hash) target.hash = window.location.hash;
  if (target.origin !== origin) return;
  if (target.pathname === path && target.search === window.location.search && target.hash === window.location.hash) return;
  window.location.replace(target.href);
})();
