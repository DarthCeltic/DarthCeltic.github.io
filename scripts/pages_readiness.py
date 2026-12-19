"""Classify the exact public revision before publishing Pages."""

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


if __name__ == "__main__":
    print(readiness(*sys.argv[1:]))
