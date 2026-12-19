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
