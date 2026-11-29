"""Verify a successful MathCase visitor fraction receipt with exact arithmetic."""
import argparse
import hashlib
import json
import re
from fractions import Fraction
from pathlib import Path

SCHEMA = "mathcase-erdos-straus-bounded-search-v1"
HASHED_FIELDS = (
    "schema", "parameter_d", "n", "identity", "bounds", "candidate",
    "exact_integer_check", "denominator_order", "statement", "outcome", "scope",
)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def natural(value):
    require(isinstance(value, str) and re.fullmatch(r"[1-9][0-9]{0,299}", value),
            "expected a positive decimal integer")
    return int(value)


def bounded_int(value, ceiling):
    require(type(value) is int and 0 < value <= ceiling, "invalid search bound or count")
    return value


def verify(receipt):
    require(isinstance(receipt, dict) and receipt.get("schema") == SCHEMA, "unknown receipt schema")
    require(receipt.get("outcome") == "WITNESS_FOUND", "expected a receipt with a witness")
    core = {key: receipt[key] for key in HASHED_FIELDS}
    encoded = json.dumps(core, ensure_ascii=False, separators=(",", ":")).encode()
    require(hashlib.sha256(encoded).hexdigest() == receipt.get("receipt_sha256"),
            "receipt digest mismatch")
    statement = "The supplied n has a positive, strictly increasing exact three-unit-fraction representation."
    require(receipt.get("statement") == statement and
            hashlib.sha256(statement.encode()).hexdigest() == receipt.get("statement_sha256"),
            "statement mismatch")
    require(
        receipt["identity"] == "4/n = 1/x + 1/y + 1/z"
        and receipt["exact_integer_check"] == "4*x*y*z = n*(x*y + x*z + y*z)"
        and receipt["denominator_order"] == "0 < x < y < z"
        and receipt["scope"] == "one n=12*d+1 and only the finite denominator bounds recorded here",
        "unexpected claim or scope",
    )
    n = natural(receipt["n"])
    require(n == 12 * natural(receipt["parameter_d"]) + 1, "denominator does not match parameter")
    x, y, z = (natural(receipt["candidate"][key]) for key in ("x", "y", "z"))
    require(x < y < z, "denominators must be strictly increasing")
    require(Fraction(4, n) == Fraction(1, x) + Fraction(1, y) + Fraction(1, z),
            "fraction identity failed")

    bounds = receipt["bounds"]
    x_start = natural(bounds["x_start"])
    x_limit = bounded_int(bounds["x_values_limit"], 100_000)
    y_limit = bounded_int(bounds["y_values_per_x"], 100_000)
    pair_limit = bounded_int(bounds["total_pair_check_limit"], 1_000_000)
    x_tested = bounded_int(bounds["x_values_tested"], x_limit)
    pairs = bounded_int(bounds["pairs_checked"], pair_limit)
    require(x_start == (n + 3) // 4 and x == x_start + x_tested - 1,
            "first denominator does not match the search bounds and count")
    remainder = Fraction(4, n) - Fraction(1, x)
    y_start = max(x + 1, remainder.denominator // remainder.numerator + 1)
    require(y_start <= y < y_start + y_limit, "second denominator is outside the search bounds")
    require(pairs == (x_tested - 1) * y_limit + y - y_start + 1, "pair count mismatch")
    return {"status": "WITNESS_VERIFIED", "n": n, "denominators": [x, y, z],
            "receipt_sha256": receipt["receipt_sha256"]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("receipt", type=Path)
    args = parser.parse_args()
    try:
        result = verify(json.loads(args.receipt.read_text(encoding="utf-8")))
    except (OSError, KeyError, TypeError, ValueError) as error:
        print(json.dumps({"status": "REJECTED", "reason": str(error)}))
        return 1
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
