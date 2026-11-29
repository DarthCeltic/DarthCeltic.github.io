(function (root) {
  "use strict";

  const statuses = {
    answered: "Answered",
    "partially-answered": "Scoped result",
    open: "Open question"
  };
  const stopWords = new Set(
    "a about all am an and any are at be by can could do does for from how i if in is it may me my of on or please some that the their them then there these they this to us was we what when where which who why will with would you your".split(" ")
  );

  function terms(text) {
    const words = text.normalize("NFKD").toLowerCase().replace(/\p{Mark}/gu, "")
      .replaceAll("√", " sqrt ").match(/[\p{Letter}\p{Number}]+/gu) || [];
    return [...new Set(words.filter((word) => !stopWords.has(word)))];
  }

  function findQuestions(questions, query, subject = "") {
    const selectedSubject = questions.filter((question) => !subject || question.subject === subject);
    const queryTerms = terms(query);
    if (!query.trim()) return selectedSubject;
    if (!queryTerms.length) return [];

    const querySet = new Set(queryTerms);
    const requiredHits = Math.min(3, Math.ceil(queryTerms.length / 3));
    return selectedSubject.map((question) => {
      const labels = terms([question.title, question.subject, ...question.keywords].join(" "));
      const hits = labels.filter((term) => querySet.has(term)).length;
      const phraseHit = question.keywords.some((keyword) => {
        const phrase = terms(keyword);
        return phrase.length > 1 && phrase.every((word) => querySet.has(word));
      });
      const score = hits >= requiredHits || phraseHit ? hits + 2 * Number(phraseHit) : 0;
      return { question, score };
    }).filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score)
      .map(({ question }) => question);
  }

  function isText(value) {
    return typeof value === "string" && Boolean(value.trim());
  }

  function isHttps(value) {
    if (!isText(value)) return false;
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password;
    } catch {
      return false;
    }
  }

  function isSitePath(value) {
    return typeof value === "string" && /^\/mathcase\/(?:[a-z0-9-]+\/)*[a-z0-9-]+\.html$/.test(value);
  }

  function readCatalog(catalog) {
    if (catalog?.schema !== "mathcase-question-catalog-v1" || !Array.isArray(catalog.questions) || !catalog.questions.length) {
      throw new Error("Unknown question catalog format.");
    }

    const ids = new Set();
    for (const question of catalog.questions) {
      if (!question || !isText(question.id) || !/^[a-z0-9-]+$/.test(question.id) || ids.has(question.id) ||
          !Object.hasOwn(statuses, question.status) ||
          ![question.title, question.subject, question.problem_type, question.question, question.example].every(isText) ||
          !Array.isArray(question.keywords) || !question.keywords.every(isText)) {
        throw new Error("Invalid question catalog record.");
      }

      const evidence = question.evidence;
      if (!evidence || ![evidence.kind, evidence.summary, evidence.scope, evidence.source?.label].every(isText) ||
          !isHttps(evidence.source?.url)) {
        throw new Error("Catalog record is missing inspectable evidence.");
      }

      if (!Array.isArray(question.approaches) || !question.approaches.length ||
          !question.approaches.every((step) => step && isText(step.label) && isText(step.why) &&
            isHttps(step.url) && (step.site_path === undefined || isSitePath(step.site_path)))) {
        throw new Error("Catalog record is missing explained next steps.");
      }
      ids.add(question.id);
    }

    return catalog.questions;
  }

  const api = { findQuestions, readCatalog, statuses };
  if (typeof module === "object" && module.exports) module.exports = api;
  root.MathCaseQuestionCatalog = api;
})(globalThis);
