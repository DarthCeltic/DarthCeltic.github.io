const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

test("coverage search and state filters reveal matching task groups and hide empty groups", () => {
  const search = { value: "", addEventListener(event, handler) { this[event] = handler; } };
  const state = { ...search, value: "all" };
  const count = {};
  const tools = { hidden: true };
  const arithmetic = { dataset: { state: "answers", search: "exact arithmetic what is 2 + 2" } };
  const primality = { dataset: { state: "checked_structured_not_plain", search: "bounded primality 97 prime" } };
  const factors = { dataset: { state: "checked_structured_not_plain", search: "integer factorization" } };
  const groupCounts = [{}, {}];
  const groups = [[arithmetic], [primality, factors]].map((cards, index) => ({
    hidden: false, open: false,
    querySelectorAll() { return cards; },
    querySelector() { return groupCounts[index]; },
  }));
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../mathcase/coverage.js"), "utf8"), {
    document: {
      getElementById(id) { return { "coverage-search": search, "coverage-state": state, "coverage-count": count }[id]; },
      querySelector() { return tools; },
      querySelectorAll() { return groups; },
    },
  });
  assert.equal(tools.hidden, false);
  assert.equal(count.textContent, "3 kinds match. Open a method for its limits.");
  assert.equal(groupCounts[1].textContent, "2 kinds");
  search.value = " PRIME ";
  search.input();
  assert.equal(arithmetic.hidden, true);
  assert.equal(groups[0].hidden, true);
  assert.equal(primality.hidden, false);
  assert.equal(groups[1].open, true);
  assert.equal(count.textContent, "1 kind matches. Open a method for its limits.");
  assert.equal(groupCounts[1].textContent, "1 kind");
  state.value = "answers";
  state.change();
  assert.equal(primality.hidden, true);
  assert.match(count.textContent, /^No matching kind/);
  search.value = "";
  search.input();
  assert.equal(arithmetic.hidden, false);
  assert.equal(primality.hidden, true);
  state.value = "all";
  state.change();
  assert.equal(groupCounts[1].textContent, "2 kinds");
  assert.equal(count.textContent, "3 kinds match. Open a method for its limits.");
});
