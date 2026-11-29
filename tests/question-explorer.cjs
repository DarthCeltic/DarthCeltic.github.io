const test = require("node:test");
const assert = require("node:assert/strict");
const { readCatalog, findQuestions } = require("../mathcase/question-catalog.js");

const catalog = {
  schema: "mathcase-question-catalog-v1",
  questions: [
    {
      id: "test-geometry", title: "Midpoint of a right triangle", subject: "Geometry",
      problem_type: "Proof", status: "answered", keywords: ["midpoint", "triangle", "right angle"],
      question: "Are the three distances equal?", example: "The example uses three integer points.",
      evidence: {
        kind: "lean-proof", summary: "A saved proof passed.", scope: "The angle is right.",
        source: { label: "Open the example", url: "https://math.example/proof" }
      },
      approaches: [
        { label: "Change the angle", why: "Test the assumption.", url: "https://math.example/check",
          site_path: "/mathcase/visitor/midpoint.html" }
      ]
    },
    {
      id: "test-graphs", title: "Can six dots avoid a one-color triangle?", subject: "Graphs",
      problem_type: "Proof", status: "answered", keywords: ["triangle", "ramsey", "six dots"],
      question: "Can the coloring avoid it?", example: "Pick the lines touching one dot.",
      evidence: {
        kind: "worked-proof", summary: "One triangle always exists.", scope: "Two colors on six dots.",
        source: { label: "Open the example", url: "https://math.example/puzzle" }
      },
      approaches: [
        { label: "Try five dots", why: "Check where the bound changes.", url: "https://math.example/five" }
      ]
    }
  ]
};

test("names, phrases and subject filters find the intended questions", () => {
  const questions = readCatalog(catalog);
  assert.equal(findQuestions(questions, "What happens at a right angle?")[0].id, "test-geometry");
  assert.equal(findQuestions(questions, "SIX DOTS triangle")[0].id, "test-graphs");
  assert.deepEqual(findQuestions(questions, "triangle", "Graphs").map((item) => item.id), ["test-graphs"]);
  assert.equal(findQuestions(questions, "").length, 2);
});

test("out-of-catalog questions stay unmatched", () => {
  const questions = readCatalog(catalog);
  assert.deepEqual(findQuestions(questions, "zeta zeros in a complex strip"), []);
  assert.deepEqual(findQuestions(questions, "what is it?"), []);
});

test("missing scope and untrusted links fail catalog validation", () => {
  const missingScope = structuredClone(catalog);
  delete missingScope.questions[0].evidence.scope;
  assert.throws(() => readCatalog(missingScope), /inspectable evidence/);

  const badLink = structuredClone(catalog);
  badLink.questions[0].approaches[0].site_path = "/mathcase/../hop.html";
  assert.throws(() => readCatalog(badLink), /explained next steps/);

  const duplicate = { ...catalog, questions: [catalog.questions[0], catalog.questions[0]] };
  assert.throws(() => readCatalog(duplicate), /Invalid question catalog record/);
});
