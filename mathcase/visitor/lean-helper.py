#!/usr/bin/env python3
"""MathCase Lean helper: check visitor-board claims with your own Lean and Mathlib.

The public Lean web editor does not accept automated clients, so the board cannot
read its verdict for you. This helper runs on your computer instead. It listens on
127.0.0.1 only, accepts requests only from the MathCase board, and checks one
arithmetic statement at a time with the Lean kernel.

It never runs Lean code sent by a web page. The board sends only the statement
(digits, brackets and arithmetic signs). The helper writes the Lean file itself from
a fixed template, tries `norm_num` on the statement and, if that fails, on its
negation, and reports exactly what Lean printed.

Usage:
    python lean-helper.py --project PATH_TO_A_LEAN_PROJECT_WITH_MATHLIB

To make a Mathlib project (about 5 GB) if you do not have one:
    lake new mathcase_check math
    cd mathcase_check
    lake exe cache get

Requires Python 3.9+ and Lean (elan) on PATH. Uses only the standard library.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HELPER_VERSION = "mathcase-lean-helper-v1"
DEFAULT_PORT = 8797
DEFAULT_ORIGINS = (
    "https://darthceltic.github.io",
    "http://localhost:8765",
    "http://127.0.0.1:8765",
)
MAX_TARGET_LENGTH = 400
MAX_BODY_BYTES = 4096
TYPE_ANNOTATION = re.compile(r":\s*(ℚ|ℕ|ℤ|Nat|Int|Rat)\s*\)")
STATEMENT_CHARACTERS = re.compile(r"^[0-9 ()+\-*/^<>=≤≥≠]+$")
RELATIONS = re.compile(r"(<=|>=|≤|≥|≠|<|>|=)")
AXIOM_LINE = re.compile(r"depends on axioms:\s*\[([^\]]*)\]")


def validate_target(target: object) -> str:
    """Return the statement if it is plain arithmetic, otherwise raise ValueError."""
    if not isinstance(target, str):
        raise ValueError("The statement must be text.")
    target = target.strip()
    if not target:
        raise ValueError("The statement is empty.")
    if len(target) > MAX_TARGET_LENGTH:
        raise ValueError(f"The statement is longer than {MAX_TARGET_LENGTH} characters.")
    annotations = TYPE_ANNOTATION.findall(target)
    if len(annotations) != 1:
        raise ValueError("The statement needs exactly one type annotation, such as (470 : ℚ).")
    bare = TYPE_ANNOTATION.sub(")", target)
    if not STATEMENT_CHARACTERS.fullmatch(bare):
        raise ValueError("Only digits, brackets, spaces, + - * / ^ and comparison signs are accepted.")
    if len(RELATIONS.findall(bare)) != 1:
        raise ValueError("The statement needs exactly one comparison, such as = or <.")
    depth = 0
    for character in bare:
        depth += character == "("
        depth -= character == ")"
        if depth < 0:
            break
    if depth != 0:
        raise ValueError("The brackets do not balance.")
    return target


def lean_source(statement: str) -> str:
    return (
        "import Mathlib.Tactic.NormNum\n\n"
        f"theorem mathcase_pipeline_claim : {statement} := by\n"
        "  norm_num\n\n"
        "#print axioms mathcase_pipeline_claim\n"
    )


def sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


class LeanRunner:
    def __init__(self, project: Path, timeout: float) -> None:
        self.project = project
        self.timeout = timeout
        self.lock = threading.Lock()
        self.cache: dict[str, dict] = {}
        lake = shutil.which("lake")
        lean = shutil.which("lean")
        if not lake or not lean:
            raise SystemExit("Lean is not on PATH. Install it with elan: https://lean-lang.org/install/")
        self.lean = lean
        self.environment = self._lake_environment(lake)
        manifest = self.project / "lake-manifest.json"
        self.lake_manifest_sha256 = hashlib.sha256(manifest.read_bytes()).hexdigest() if manifest.is_file() else None
        version = self._run([lean, "--version"], 60).stdout.strip()
        number = re.search(r"version ([0-9][^,\s]*)", version)
        self.lean_version = f"Lean {number.group(1)}" if number else version

    def _lake_environment(self, lake: str) -> dict:
        if not (self.project / "lakefile.toml").exists() and not (self.project / "lakefile.lean").exists():
            raise SystemExit(f"{self.project} is not a Lean project (no lakefile).")
        result = self._run([lake, "env"], 300)
        if result.returncode != 0:
            raise SystemExit("`lake env` failed in the project:\n" + result.stderr)
        environment = dict(os.environ)
        for line in result.stdout.splitlines():
            name, _, value = line.partition("=")
            if name in {"LEAN_PATH", "LEAN_SYSROOT", "LEAN_SRC_PATH", "LEAN", "PATH"}:
                environment[name] = value
        if "LEAN_PATH" not in environment:
            raise SystemExit("`lake env` did not report LEAN_PATH; is Mathlib built in this project?")
        return environment

    def warm(self) -> None:
        """Read every .olean once, in order, so Lean's first import comes from memory.

        Lean maps these files and reads them in small pieces; on a hard drive that is
        many times slower than one straight read.
        """
        started = time.monotonic()
        total = 0
        for folder in self.environment.get("LEAN_PATH", "").split(os.pathsep):
            for path in Path(folder).rglob("*.olean") if folder and Path(folder).is_dir() else ():
                try:
                    with path.open("rb") as handle:
                        while chunk := handle.read(1 << 20):
                            total += len(chunk)
                except OSError:
                    continue
        seconds = round(time.monotonic() - started)
        print(f"Mathlib is in memory ({total / 1e9:.1f} GB read in {seconds} s). Checks will be faster now.", flush=True)

    def _run(self, command: list, timeout: float, env: dict | None = None) -> subprocess.CompletedProcess:
        process = subprocess.Popen(
            command,
            cwd=self.project,
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
        try:
            stdout, stderr = process.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            if os.name == "nt":
                subprocess.run(["taskkill", "/T", "/F", "/PID", str(process.pid)], capture_output=True)
            else:
                process.kill()
            stdout, stderr = process.communicate()
            return subprocess.CompletedProcess(command, None, stdout, stderr)
        return subprocess.CompletedProcess(command, process.returncode, stdout, stderr)

    def _check_once(self, statement: str) -> dict:
        source = lean_source(statement)
        with tempfile.TemporaryDirectory(prefix="mathcase-lean-") as folder:
            path = Path(folder) / "MathCaseClaim.lean"
            path.write_text(source, encoding="utf-8", newline="\n")
            started = time.monotonic()
            result = self._run([self.lean, str(path)], self.timeout, self.environment)
            elapsed = round(time.monotonic() - started, 1)
        output = (result.stdout + result.stderr).replace(str(path), "MathCaseClaim.lean").strip()
        axioms_match = AXIOM_LINE.search(output)
        axioms = [item.strip() for item in axioms_match.group(1).split(",") if item.strip()] if axioms_match else []
        axioms_reported = axioms_match is not None or "does not depend on any axioms" in output
        accepted = (
            result.returncode == 0
            and axioms_reported
            and "sorryAx" not in axioms
            and "error" not in output.lower()
        )
        return {
            "statement": statement,
            "source": source,
            "sourceSha256": sha256(source),
            "accepted": accepted,
            "timedOut": result.returncode is None,
            "exitCode": result.returncode,
            "axioms": axioms,
            "output": output[-4000:],
            "seconds": elapsed,
        }

    def check(self, statement: str) -> dict:
        key = sha256(statement)
        with self.lock:
            if key in self.cache:
                return {**self.cache[key], "cached": True}
            claim = self._check_once(statement)
            negation = None
            if not claim["accepted"] and not claim["timedOut"]:
                negation = self._check_once(f"¬ ({statement})")
            if claim["accepted"]:
                verdict = "LEAN_PROVED"
            elif negation and negation["accepted"]:
                verdict = "LEAN_DISPROVED"
            elif claim["timedOut"]:
                verdict = "LEAN_TIMED_OUT"
            else:
                verdict = "LEAN_UNDECIDED"
            report = {
                "schema": HELPER_VERSION,
                "verdict": verdict,
                "statement": statement,
                "statementSha256": key,
                "leanVersion": self.lean_version,
                "lakeManifestSha256": self.lake_manifest_sha256,
                "checkedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "claim": claim,
                "negation": negation,
                "cached": False,
            }
            self.cache[key] = report
            return report


def make_handler(runner: LeanRunner, origins: set, port: int):
    hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}

    class Handler(BaseHTTPRequestHandler):
        server_version = HELPER_VERSION

        def log_message(self, format: str, *args) -> None:
            sys.stderr.write("[lean-helper] " + (format % args) + "\n")

        def _allowed(self) -> str | None:
            if self.headers.get("Host", "") not in hosts:
                self._send(403, {"error": "Unexpected Host header."})
                return None
            origin = self.headers.get("Origin", "")
            if origin not in origins:
                self._send(403, {"error": "This helper only answers the MathCase board.", "origin": origin})
                return None
            return origin

        def _send(self, status: int, payload: dict, origin: str | None = None) -> None:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            if origin:
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
            self.end_headers()
            self.wfile.write(body)

        def do_OPTIONS(self) -> None:
            origin = self._allowed()
            if not origin:
                return
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Methods", "GET, POST")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Access-Control-Max-Age", "600")
            self.send_header("Vary", "Origin")
            self.end_headers()

        def do_GET(self) -> None:
            origin = self._allowed()
            if not origin:
                return
            if self.path != "/health":
                self._send(404, {"error": "Not found."}, origin)
                return
            self._send(200, {"schema": HELPER_VERSION, "leanVersion": runner.lean_version, "ready": True}, origin)

        def do_POST(self) -> None:
            try:
                length = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                length = -1
            if length <= 0 or length > MAX_BODY_BYTES:
                self.close_connection = True
                self._send(413, {"error": "Request body is missing or too large."})
                return
            # Read the bounded body first so a refusal never resets the connection.
            body = self.rfile.read(length)
            origin = self._allowed()
            if not origin:
                return
            if self.path != "/check":
                self._send(404, {"error": "Not found."}, origin)
                return
            try:
                request = json.loads(body.decode("utf-8"))
                statement = validate_target(request.get("statement") if isinstance(request, dict) else None)
            except (ValueError, UnicodeDecodeError) as error:
                self._send(400, {"error": str(error)}, origin)
                return
            self._send(200, runner.check(statement), origin)

    return Handler


def main() -> None:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(errors="replace")
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--project", required=True, type=Path, help="Lean project folder with Mathlib built")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    parser.add_argument("--timeout", type=float, default=300.0, help="seconds allowed per Lean run")
    parser.add_argument("--allow-origin", action="append", default=[], help="extra page origin to answer")
    parser.add_argument("--check", help="check one statement in the terminal and exit")
    warm_options = parser.add_mutually_exclusive_group()
    warm_options.add_argument("--warm", action="store_true", help="pre-read built Lean modules at startup")
    warm_options.add_argument("--no-warm", action="store_false", dest="warm", help="skip pre-reading modules (default)")
    parser.set_defaults(warm=False)
    arguments = parser.parse_args()
    runner = LeanRunner(arguments.project.resolve(), arguments.timeout)
    if arguments.check:
        statement = validate_target(arguments.check)
        if arguments.warm:
            runner.warm()
        print(json.dumps(runner.check(statement), ensure_ascii=False, indent=2))
        return
    if arguments.warm:
        print("Reading Mathlib into memory in the background so the first check is faster...", flush=True)
        threading.Thread(target=runner.warm, daemon=True).start()
    origins = set(DEFAULT_ORIGINS) | set(arguments.allow_origin)
    server = ThreadingHTTPServer(("127.0.0.1", arguments.port), make_handler(runner, origins, arguments.port))
    print(f"MathCase Lean helper ready on http://127.0.0.1:{arguments.port} ({runner.lean_version})")
    print("Leave this window open, then press \"Check with my Lean\" on the MathCase board.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
