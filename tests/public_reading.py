"""Check the default reading view of the public results and research pages."""

from hashlib import sha256
from html.parser import HTMLParser
from pathlib import Path
import re
import unittest


class ReadingView(HTMLParser):
    def __init__(self):
        super().__init__()
        self.in_main = False
        self.details = []
        self.in_summary = False
        self.in_script = False
        self.text = []

    def handle_starttag(self, tag, attrs):
        if tag == "main":
            self.in_main = True
        elif tag == "details":
            self.details.append("open" in dict(attrs))
        elif tag == "summary":
            self.in_summary = True
        elif tag in ("script", "style"):
            self.in_script = True

    def handle_endtag(self, tag):
        if tag == "main":
            self.in_main = False
        elif tag == "details":
            self.details.pop()
        elif tag == "summary":
            self.in_summary = False
        elif tag in ("script", "style"):
            self.in_script = False

    def handle_data(self, data):
        if not self.in_main or self.in_script:
            return
        ancestors = self.details[:-1] if self.in_summary else self.details
        if all(ancestors):
            self.text.append(data)


class PublicReadingTests(unittest.TestCase):
    def test_research_identifiers_stay_in_the_evidence(self):
        root = Path(__file__).resolve().parents[1] / "mathcase"
        technical_label = re.compile(r"\b[0-9a-f]{64}\b|\bM31[ -]step[ -]34\b|\bM0 packet SHA", re.I)
        for name in ("work.html", "collatz.html", "frontier.html", "roadmap.html"):
            with self.subTest(page=name):
                view = ReadingView()
                view.feed((root / name).read_text(encoding="utf-8"))
                self.assertTrue(view.text, "Expected a visible article")
                self.assertNotRegex(" ".join(view.text), technical_label)

    def test_research_cards_explain_the_860_families_and_current_ramsey_replay(self):
        root = Path(__file__).resolve().parents[1] / "mathcase"
        cases = (root / "cases.html").read_text(encoding="utf-8")
        diagnostics = (root / "diagnostics.html").read_text(encoding="utf-8")

        m31 = re.search(
            r'<article class="case-card-page" id="collatz-m31-lift">(.*?)</article>',
            cases,
            re.S,
        )
        self.assertIsNotNone(m31)
        self.assertIn("860 selected groups of Collatz starting numbers", m31.group(1))
        self.assertIn("Each group contains infinitely many starts", m31.group(1))
        self.assertIn("does not run Lean", m31.group(1))
        self.assertIn("not a proof that every Collatz sequence reaches 1", m31.group(1))
        self.assertIn("860 selected groups of Collatz starting numbers", diagnostics)

        r66 = re.search(
            r'<article class="case-card-page" id="ramsey66">(.*?)</article>',
            cases,
            re.S,
        )
        self.assertIsNotNone(r66)
        self.assertIn("fresh MathCase output folder", r66.group(1))
        self.assertIn("Read what Lean checked and how to rebuild it", r66.group(1))
        self.assertIn("Browse the replay files and earlier run history", r66.group(1))
        self.assertNotRegex(r66.group(1), r'href="[^"]+\.json')
        self.assertIn("A stranger has not yet independently rebuilt it", r66.group(1))
        self.assertIn("independent mathematical review remains open", r66.group(1))
        self.assertNotIn("fresh replay remains open", r66.group(1))

        frontier = (root / "frontier.html").read_text(encoding="utf-8")
        self.assertIn("a stranger has not yet reproduced the run", frontier)
        self.assertNotIn("pinned image is not verified as anonymously pullable", frontier)
        self.assertIn("Browse the replay files and earlier run history", frontier)
        self.assertIn("six bounded C7 code-search results", frontier)
        self.assertIn("161,280 candidates across 84 starts", frontier)
        self.assertIn("shannon-c7-368-multiseed-neighborhood-v1", frontier)
        self.assertIn("five C7 launcher routes", frontier)
        self.assertIn("c7-multiseed-neighborhood", frontier)
        self.assertIn("Check your own 208-coloring", frontier)
        self.assertIn("10,712 distinct-addend triples", frontier)

    def test_vdw_2_7_card_separates_witness_family_and_open_question(self):
        root = Path(__file__).resolve().parents[1] / "mathcase"
        frontier = (root / "frontier.html").read_text(encoding="utf-8")
        card = re.search(r'<article class="frontier-card" id="vdw-2-7">(.*?)</article>', frontier, re.S)
        self.assertIsNotNone(card)
        text = card.group(1)
        self.assertIn("1 through 3,703", text)
        self.assertIn("W(2,7) ≥ 3,704", text)
        self.assertIn("617 cases", text)
        self.assertIn("That family is ruled out; other colorings are not.", text)
        self.assertIn("general certificate covering every coloring at length 3,704", text)
        self.assertNotIn("W(2,7) = 3,704", text)
        self.assertNotIn("every coloring at length 3,704 fails", text)

    def test_collatz_twelve_of_twenty_density_is_plain_and_bounded(self):
        root = Path(__file__).resolve().parents[1] / "mathcase"
        collatz = (root / "collatz.html").read_text(encoding="utf-8")
        self.assertIn("natural density exactly 62,985/524,288", collatz)
        self.assertIn("about 12.0134%", collatz)
        self.assertIn("other starts may also be", collatz)
        self.assertIn("proves no global convergence", collatz)

    def test_prime_envelope_case_is_human_facing_and_bounded(self):
        root = Path(__file__).resolve().parents[1] / "mathcase"
        page = (root / "visitor" / "prime-envelope.html").read_text(encoding="utf-8")
        script = (root / "visitor" / "prime-envelope-case.js").read_text(encoding="utf-8")
        self.assertIn("How close can a fraction get", page)
        self.assertIn("Try a bounded prime-denominator question", (root / "cases.html").read_text(encoding="utf-8"))
        self.assertIn("CHECKED_WITNESS_UNDER_CAP", script)
        self.assertIn("PROVED_EXCLUSION_UNDER_CAP", script)
        self.assertIn("A larger denominator may still work", script)
        self.assertIn("does not start a new Lean proof", page)
        self.assertIn("receipt_sha256", script)
        self.assertIn("Choose a prime and an offset", page)
        self.assertIn("at or below", page)
        self.assertIn("A neutral answer", page)
        self.assertNotIn("A gray answer", page)
        self.assertIn("check_input.py", page)
        self.assertIn("--verify mathcase-prime-envelope-883-s3.json", page)
        self.assertIn("does not run Lean again for each input", page)
        self.assertIn("run_public_case.py prime-envelope", page)
        self.assertIn('format: "mathcase-prime-envelope-input-v1"', script)
        self.assertIn("EVALUATOR_SHA256", script)
        self.assertIn("recomputes the math", script)

    def test_midpoint_case_is_exact_and_replayable(self):
        root = Path(__file__).resolve().parents[1] / "mathcase"
        page = (root / "visitor" / "midpoint.html").read_text(encoding="utf-8")
        script = (root / "visitor" / "midpoint-case.js").read_text(encoding="utf-8")
        self.assertIn(f'midpoint-case.js?v={sha256(script.encode()).hexdigest()[:12]}', page)
        self.assertIn("Is the midpoint of a right triangle equally far", page)
        self.assertIn("Try the exact midpoint geometry case", (root / "cases.html").read_text(encoding="utf-8"))
        self.assertIn("RIGHT_ANGLE_EQUAL_DISTANCES", script)
        self.assertIn("NOT_RIGHT_ANGLE", script)
        self.assertIn("exact integer arithmetic", script)
        self.assertIn("receipt_sha256", script)
        self.assertIn("#midpoint-receipt=", script)
        self.assertIn("fromFragment", script)
        self.assertIn("hashchange", script)
        self.assertIn("fragmentLoadId", script)
        self.assertIn("fingerprint does not match", script)
        self.assertIn("stored result does not match a fresh calculation", script)
        self.assertIn("5c681f34857d51e38e23f8de86aeea29a38eb685c20a5d692d09ff32cf8e0261", page)
        self.assertIn("does not start a new Lean proof", page)

    def test_workbench_makes_embedded_check_steps_explicit(self):
        root = Path(__file__).resolve().parents[1] / "mathcase"
        page = (root / "visitor" / "index.html").read_text(encoding="utf-8")
        self.assertIn('class="lean-check-steps"', page)
        self.assertIn("Open Lean editor below", page)
        self.assertIn("you are responsible for checking that they say the same thing", page)
        self.assertIn("A pinned local check and receipt are available", page)

    def test_workbench_surfaces_plain_language_starters(self):
        root = Path(__file__).resolve().parents[1] / "mathcase"
        page = (root / "visitor" / "index.html").read_text(encoding="utf-8")
        self.assertIn('?starter=counterexample#case-title', page)
        self.assertIn('?starter=prime#case-title', page)
        self.assertIn('?starter=transfer#case-title', page)
        self.assertIn('Start with:', page)
        self.assertIn('../tools.html?example=triangle-sample#triangle-game', page)
        self.assertIn('check a sample six-dot coloring, then save its receipt', page)

    def test_triangle_activity_has_replayable_receipt_controls(self):
        root = Path(__file__).resolve().parents[1] / "mathcase"
        page = (root / "tools.html").read_text(encoding="utf-8")
        script = (root / "triangle-game.js").read_text(encoding="utf-8")
        self.assertIn('id="triangle-save"', page)
        self.assertIn('id="triangle-load"', page)
        self.assertIn("mathcase-ramsey-triangle-receipt-v1", script)
        self.assertIn("all 15 lines", script)
        self.assertIn("fingerprint does not match", script)
        self.assertIn('get("example")', script)
        self.assertIn('requestedExample === "triangle-sample"', script)
        self.assertIn("section.open = true", script)

    def test_question_and_activity_surfaces_lead_with_one_action_and_result(self):
        root = Path(__file__).resolve().parents[1] / "mathcase"
        explore = (root / "explore.html").read_text(encoding="utf-8")
        explore_js = (root / "explore.js").read_text(encoding="utf-8")
        explore_css = (root / "explore.css").read_text(encoding="utf-8")
        tools = (root / "tools.html").read_text(encoding="utf-8")

        self.assertIn('id="question-primary-action"', explore)
        self.assertIn('id="question-primary-link"', explore)
        self.assertIn('const firstStep = question.approaches[0];', explore_js)
        self.assertIn('primaryLink.href = firstStep.site_path || firstStep.url;', explore_js)
        self.assertIn('showResults(true);', explore_js)
        self.assertIn('title.scrollIntoView({ block: "start", behavior: "auto" });', explore_js)
        self.assertIn('window.scrollTo({', explore_js)
        self.assertIn('behavior: "instant",', explore_js)
        self.assertIn('subject.addEventListener("change", () => showResults());', explore_js)
        self.assertIn(".question-primary-action", explore_css)
        self.assertIn('id="question-example"', explore)
        self.assertIn('Choose another approach', explore)
        self.assertIn("Can six dots avoid a one-color triangle?", tools)
        self.assertIn('id="triangle-check"', tools)
        self.assertIn('id="triangle-status"', tools)

    def test_roadmap_does_not_call_live_geometry_planned(self):
        root = Path(__file__).resolve().parents[1] / "mathcase"
        page = (root / "roadmap.html").read_text(encoding="utf-8")
        self.assertIn('href="work.html#geometry-midpoint"', page)
        self.assertIn("available now", page)
        self.assertNotIn("planned geometry example", page.lower())

    def test_judge_navigation_targets_visible_guide(self):
        root = Path(__file__).resolve().parents[1] / "mathcase"
        home = (root / "index.html").read_text(encoding="utf-8")
        anchor = (root / "judge-guide-anchor.js").read_text(encoding="utf-8")
        self.assertIn('href="#judge-guide">Proof walkthrough</a>', home)
        self.assertIn('id="judge-guide"', home)
        self.assertIn('window.location.hash !== "#judge-guide"', anchor)
        self.assertIn('guide.open = true', anchor)
        for name in ("cases.html", "explore.html", "results-index.html", "roadmap.html", "tools.html", "work.html"):
            with self.subTest(page=name):
                page = (root / name).read_text(encoding="utf-8")
                self.assertIn("index.html#judge-guide", page)

    def test_prime_examples_and_collatz_exponents_survive_plain_text_reading(self):
        root = Path(__file__).resolve().parents[1] / "mathcase"
        prime = (root / "visitor" / "prime-envelope.html").read_text(encoding="utf-8")
        home = (root / "index.html").read_text(encoding="utf-8")
        intro = prime.split('class="prime-next-action"', 1)[1].split("</p>", 1)[0]
        without_controls = re.sub(r"<button\b.*?</button>", "", intro, flags=re.S)
        self.assertIn("p = 881", without_controls)
        self.assertIn("p = 883", without_controls)
        lift = home.split('id="c2-p1"', 1)[1].split("</div>", 1)[0]
        self.assertIn("6^a &lt; 2^d", lift)

    def test_featured_replay_uses_the_shown_theorem_and_hosted_setup(self):
        home = (Path(__file__).resolve().parents[1] / "mathcase/index.html").read_text(encoding="utf-8")
        self.assertIn("at_most_fourteen_of_twenty_three_descend", home)
        self.assertIn("7,507,638", home)
        self.assertIn("AtMostFourteen23.lean", home)
        self.assertIn('collatz-parity-envelope-23-14 --lean "$(elan which lean)"', home)
        self.assertIn("https://github.com/DarthCeltic/MathCase/blob/main/docs/hosted-mcp.md", home)
        self.assertIn('href="about.html"', home)

    def test_homepage_exposes_contact_and_the_public_case_desk(self):
        root = Path(__file__).resolve().parents[1] / "mathcase"
        home = (root / "index.html").read_text(encoding="utf-8")
        hero = home.split('class="sc-hero"', 1)[1].split("</section>", 1)[0]
        self.assertIn('href="/#contact">Work with Ryan', hero)
        self.assertIn('id="case-desk"', hero)
        self.assertIn('href="reader.html?scope=public#case/hero-prime-divisibility-r1"', hero)
        self.assertIn("Open the public Case Desk", hero)
        self.assertIn("The full Case Desk workspace runs locally", hero)

    def test_prime_exchange_describes_the_hint_in_the_saved_first_request(self):
        root = Path(__file__).resolve().parents[1] / "mathcase"
        home = (root / "index.html").read_text(encoding="utf-8")
        exchange = home.split('id="exchange"', 1)[1].split("</section>", 1)[0]
        self.assertIn("proof hint that applies the lemma using both assumptions", exchange)
        self.assertIn("839fdde23132312bf064f407a1caea774bf77b74", exchange)
        self.assertIn("provider-call-03fc4531d62acfb94a871d921ad5bc67.request.json", exchange)
        self.assertNotIn("known proof is withheld", exchange.lower())


if __name__ == "__main__":
    unittest.main()
