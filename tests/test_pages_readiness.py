import importlib.util
from pathlib import Path
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts/pages_readiness.py"
spec = importlib.util.spec_from_file_location("pages_readiness", SCRIPT)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class PagesReadinessTests(unittest.TestCase):
    def test_requires_exact_host_and_both_successes(self):
        self.assertEqual(module.readiness("abc", "abc", "success", "success"), "ready")
        self.assertEqual(module.readiness("abc", "old", "success", "success"), "waiting")
        self.assertEqual(module.readiness("", "", "success", "success"), "waiting")
        self.assertEqual(module.readiness("abc", "abc", "success", "pending"), "waiting")

    def test_failed_or_cancelled_checks_never_publish(self):
        for status in module.FAILED:
            with self.subTest(status=status):
                self.assertEqual(module.readiness("abc", "abc", status, "success"), "failed")
                self.assertEqual(module.readiness("abc", "abc", "success", status), "failed")

    def test_skipped_runs_do_not_mask_real_outcomes(self):
        def run(conclusion, **changes):
            return {"head_sha": "abc", "head_branch": "main", "event": "workflow_run",
                    "conclusion": conclusion, **changes}
        self.assertEqual(module.latest_verification([run("skipped"), run("success")], "abc"), "success")
        self.assertEqual(module.latest_verification([run("skipped"), run("failure"), run("success")], "abc"), "failure")
        self.assertEqual(module.latest_verification([run(None), run("success")], "abc"), "pending")
        self.assertEqual(module.latest_verification([run("skipped"), run("success", head_sha="other"),
                                                       run("success", head_branch="topic")], "abc"), "pending")

    def test_a_scheduled_run_skips_only_when_both_revisions_are_live(self):
        engine = 'const SOURCE_REVISION = "abc";'
        self.assertTrue(module.already_published(engine, "site1\n", "abc", "site1"))
        # A merged site change must publish even though the source pin is unchanged.
        self.assertFalse(module.already_published(engine, "site0", "abc", "site1"))
        self.assertFalse(module.already_published(engine, "", "abc", "site1"))
        self.assertFalse(module.already_published('const SOURCE_REVISION = "old";', "site1", "abc", "site1"))
