"""Classify the exact public revision before publishing Pages."""

import json
import sys

FAILED = {"failure", "cancelled", "timed_out", "action_required", "startup_failure"}


def readiness(revision, live, tests, verification):
    if not revision or live != revision:
        return "waiting"
    if tests in FAILED or verification in FAILED:
        return "failed"
    if tests == verification == "success":
        return "ready"
    return "waiting"


def latest_verification(runs, revision):
    """Ignore skipped workflow runs while retaining the latest real outcome."""
    for run in runs:
        if (run.get("head_sha") == revision and run.get("head_branch") == "main"
                and run.get("event") == "workflow_run"
                and run.get("conclusion") != "skipped"):
            return run.get("conclusion") or "pending"
    return "pending"


if __name__ == "__main__":
    if sys.argv[1] == "--select-run":
        print(latest_verification(json.load(sys.stdin)["workflow_runs"], sys.argv[2]))
    else:
        print(readiness(*sys.argv[1:]))
