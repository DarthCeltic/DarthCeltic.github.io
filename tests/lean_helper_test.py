"""Safety tests for mathcase/visitor/lean-helper.py (no Lean needed)."""

from __future__ import annotations

import http.client
import importlib.util
import json
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path

HELPER = Path(__file__).resolve().parents[1] / "mathcase" / "visitor" / "lean-helper.py"
spec = importlib.util.spec_from_file_location("lean_helper", HELPER)
helper = importlib.util.module_from_spec(spec)
spec.loader.exec_module(helper)

TRAINS = "(470 : ℚ) / ((811 / 25) * (25146 / 15625)) < (785 / 2) / ((1333 / 50) * (25146 / 15625))"


class ValidateTarget(unittest.TestCase):
    def test_accepts_pipeline_statements(self):
        for statement in (
            TRAINS,
            "(80 : ℚ) * 2 + 70 * 2 = 300",
            "(90 : ℚ) * (3 / 2) - 60 * (3 / 2) = 45",
            "(2 + 3 : Nat) = 5",
            "(2 ^ 10 : Nat) = 1024",
        ):
            self.assertEqual(helper.validate_target(statement), statement)

    def test_rejects_anything_but_arithmetic(self):
        for statement in (
            "",
            "(1 : ℚ) = 1 := by trivial\n#eval IO.println 1",
            "(1 : ℚ) = 1 ∧ True",
            "(x : ℚ) = 1",
            "1 = 1",
            "(1 : ℚ) = 1 = 1",
            "(1 : ℚ) < 2 ∨ (3 : ℚ) < 4",
            "((1 : ℚ) = 1",
            "(1 : ℚ) = 1)",
            "(1 : ℚ) = 1 -- comment",
            "(1 : ℚ) = " + "1" * 500,
            None,
            42,
        ):
            with self.assertRaises(ValueError, msg=repr(statement)):
                helper.validate_target(statement)

    def test_source_is_a_fixed_template(self):
        source = helper.lean_source(TRAINS)
        self.assertTrue(source.startswith("import Mathlib.Tactic.NormNum\n\ntheorem mathcase_pipeline_claim : "))
        self.assertIn("  norm_num\n\n#print axioms mathcase_pipeline_claim\n", source)
        self.assertEqual(source.count("\n#"), 1)


class FakeRunner:
    lean_version = "Lean (version 4.33.1, test)"

    def __init__(self):
        self.statements = []

    def check(self, statement):
        self.statements.append(statement)
        return {"schema": helper.HELPER_VERSION, "verdict": "LEAN_PROVED", "statement": statement}


class HelperServer(unittest.TestCase):
    def setUp(self):
        self.runner = FakeRunner()
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), helper.make_handler(self.runner, set(helper.DEFAULT_ORIGINS), 0))
        self.port = self.server.server_address[1]
        # Rebuild with the real port so the Host check matches.
        self.server.RequestHandlerClass = helper.make_handler(self.runner, set(helper.DEFAULT_ORIGINS), self.port)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()

    def request(self, method, path, body=None, origin="https://darthceltic.github.io", host=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        headers = {"Host": host or f"127.0.0.1:{self.port}", "Content-Type": "application/json"}
        if origin is not None:
            headers["Origin"] = origin
        payload = json.dumps(body).encode("utf-8") if body is not None else None
        connection.request(method, path, body=payload, headers=headers)
        response = connection.getresponse()
        data = response.read()
        result = (response.status, dict(response.getheaders()), json.loads(data) if data else None)
        connection.close()
        return result

    def test_board_can_check_a_statement(self):
        status, headers, body = self.request("POST", "/check", {"statement": TRAINS})
        self.assertEqual(status, 200)
        self.assertEqual(body["verdict"], "LEAN_PROVED")
        self.assertEqual(headers["Access-Control-Allow-Origin"], "https://darthceltic.github.io")
        self.assertEqual(self.runner.statements, [TRAINS])

    def test_preflight_allows_private_network(self):
        status, headers, _ = self.request("OPTIONS", "/check")
        self.assertEqual(status, 204)
        self.assertEqual(headers["Access-Control-Allow-Private-Network"], "true")

    def test_other_sites_are_refused(self):
        for origin in ("https://evil.example", "null", None):
            status, headers, _ = self.request("POST", "/check", {"statement": TRAINS}, origin=origin)
            self.assertEqual(status, 403)
            self.assertNotIn("Access-Control-Allow-Origin", headers)
        self.assertEqual(self.runner.statements, [])

    def test_rebound_host_names_are_refused(self):
        status, _, _ = self.request("GET", "/health", host="attacker.example")
        self.assertEqual(status, 403)

    def test_code_is_refused_before_lean_runs(self):
        status, _, body = self.request("POST", "/check", {"statement": "(1 : ℚ) = 1 := by trivial\n#eval 1"})
        self.assertEqual(status, 400)
        self.assertIn("Only digits", body["error"])
        self.assertEqual(self.runner.statements, [])

    def test_health(self):
        status, _, body = self.request("GET", "/health")
        self.assertEqual(status, 200)
        self.assertTrue(body["ready"])


if __name__ == "__main__":
    unittest.main(verbosity=1)
