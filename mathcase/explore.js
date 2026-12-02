(function () {
  "use strict";

  const catalog = MathCaseQuestionCatalog;
  const byId = (id) => document.getElementById(id);
  const form = byId("question-filter");
  const searchPanel = byId("catalog-search");
  const search = byId("question-search");
  const subject = byId("question-subject");
  const list = byId("question-list");
  const listToggle = byId("question-list-toggle");
  const layout = byId("catalog-layout");
  const empty = byId("catalog-empty");
  const status = byId("catalog-status");
  const fallback = byId("catalog-fallback");

  let questions = [];
  let activeId = new URLSearchParams(location.search).get("case");

  function element(tag, value, className) {
    const node = document.createElement(tag);
    node.textContent = value;
    if (className) node.className = className;
    return node;
  }

  function showQuestion(question, focus = false) {
    activeId = question.id;
    for (const button of list.querySelectorAll("button")) {
      button.setAttribute("aria-pressed", String(button.dataset.caseId === activeId));
    }

    const entryLevel = {
      answered: "Worked example",
      "partially-answered": "Example and research question",
      open: "Open research question"
    };
    byId("question-meta").replaceChildren(
      element("span", question.subject),
      element("span", entryLevel[question.status] || question.problem_type),
      element("span", catalog.statuses[question.status], "question-" + question.status)
    );
    byId("question-title").textContent = question.title;
    byId("question-statement").textContent = question.question;
    byId("question-example").textContent = question.example;
    const firstStep = question.approaches[0];
    const primaryAction = byId("question-primary-action");
    const primaryLink = byId("question-primary-link");
    const primaryWhy = byId("question-primary-why");
    if (firstStep) {
      primaryLink.replaceChildren(document.createTextNode(firstStep.label + " "), element("span", "→"));
      primaryLink.lastElementChild.setAttribute("aria-hidden", "true");
      primaryLink.href = firstStep.site_path || firstStep.url;
      primaryWhy.textContent = firstStep.why;
      primaryAction.hidden = false;
    } else {
      primaryAction.hidden = true;
    }
    byId("question-result").textContent = question.evidence.summary;
    byId("question-scope").textContent = question.evidence.scope;
    byId("question-source").textContent = question.evidence.source.label;
    byId("question-source").href = question.evidence.source.url;
    byId("evidence-details").open = false;
    byId("question-approaches").replaceChildren(...question.approaches.map((step) => {
      const item = document.createElement("li");
      const link = element("a", step.label);
      link.href = step.site_path || step.url;
      item.append(link, element("p", step.why));
      return item;
    }));

    const uri = new URL(location.href);
    if (uri.searchParams.get("case") !== activeId) {
      uri.searchParams.set("case", activeId);
      history.replaceState(null, "", uri);
    }
    if (focus) {
      listToggle.setAttribute("aria-expanded", "false");
      const title = byId("question-title");
      title.focus();
      title.scrollIntoView({ block: "start", behavior: "auto" });
      window.scrollTo({
        top: Math.max(0, title.getBoundingClientRect().top + window.scrollY - 16),
        behavior: "instant",
      });
    }
  }

  function showResults(focusResult = false) {
    const matches = catalog.findQuestions(questions, search.value, subject.value);
    status.textContent = matches.length === 1 ? "1 question found" :
      matches.length ? matches.length + " questions found" : "No questions found";
    list.replaceChildren(...matches.map((question) => {
      const item = document.createElement("li");
      const button = element("button", question.title);
      button.append(element("small", question.subject));
      button.type = "button";
      button.dataset.caseId = question.id;
      button.addEventListener("click", () => showQuestion(question, true));
      item.append(button);
      return item;
    }));
    listToggle.setAttribute("aria-expanded", "false");
    layout.classList.toggle("explore-single", matches.length === 1);
    layout.hidden = matches.length === 0;
    empty.hidden = matches.length > 0;
    if (matches.length) {
      showQuestion(matches.find((question) => question.id === activeId) || matches[0], focusResult);
    }
  }

  listToggle.addEventListener("click", () => {
    const isOpen = listToggle.getAttribute("aria-expanded") === "true";
    listToggle.setAttribute("aria-expanded", String(!isOpen));
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    showResults(true);
  });
  subject.addEventListener("change", () => showResults());
  search.addEventListener("input", () => {
    if (!search.value) showResults();
  });

  async function loadQuestions() {
    status.textContent = "Loading questions…";
    try {
      const response = await fetch(byId("catalog-source").href);
      if (!response.ok) throw new Error("Could not load the question catalog.");
      questions = catalog.readCatalog(await response.json());
    } catch {
      status.textContent = "The question catalog could not be loaded.";
      return;
    }

    for (const name of Array.from(new Set(questions.map((question) => question.subject))).sort()) {
      subject.append(new Option(name, name));
    }
    searchPanel.open = window.matchMedia("(min-width: 46.01rem)").matches;
    searchPanel.hidden = false;
    fallback.hidden = true;
    showResults();
    // The catalog renders after the browser has already jumped to any URL
    // fragment, which shifts the page. Return to the requested section.
    const target = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (target) target.scrollIntoView({ block: "start", behavior: "auto" });
  }

  loadQuestions();
})();
