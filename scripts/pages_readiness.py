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


def already_published(engine, live_site_commit, revision, site_commit):
    """A scheduled run may skip only when the source and site revisions are both live."""
    return (f'const SOURCE_REVISION = "{revision}";' in engine
            and live_site_commit.strip() == site_commit)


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
    elif sys.argv[1] == "--published":
        print("yes" if already_published(sys.stdin.read(), sys.argv[4], sys.argv[2], sys.argv[3]) else "no")
    else:
        print(readiness(*sys.argv[1:]))
