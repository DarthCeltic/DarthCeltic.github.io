#!/usr/bin/env python3
"""Independent exact check for the 4x5 triangular-torus half-filled dip.

The graph has vertices (row, column) on Z/4 x Z/5 and edges in the
right, down, and down-right directions.  This intentionally does not import
MathCase code: it compares a direct vertex-subset enumeration with a row-mask
transfer enumeration, then checks a control graph with all
20 diagonal edges removed.
"""

from __future__ import annotations

import argparse
import hashlib
import itertools
import json
from collections import Counter
from pathlib import Path

ROWS = 4
COLS = 5
K = 10
N = ROWS * COLS


def vertex_id(r: int, c: int) -> int:
    return (r % ROWS) * COLS + (c % COLS)


def build_edges(include_diagonal: bool = True) -> tuple[tuple[int, int], ...]:
    edges: set[tuple[int, int]] = set()
    for r in range(ROWS):
        for c in range(COLS):
            u = vertex_id(r, c)
            for dr, dc in ((0, 1), (1, 0)):
                v = vertex_id(r + dr, c + dc)
                edges.add(tuple(sorted((u, v))))
            if include_diagonal:
                v = vertex_id(r + 1, c + 1)
                edges.add(tuple(sorted((u, v))))
    return tuple(sorted(edges))


def cut_size(subset: frozenset[int], edges: tuple[tuple[int, int], ...]) -> int:
    return sum((u in subset) != (v in subset) for u, v in edges)


def direct_histogram(edges: tuple[tuple[int, int], ...]) -> Counter[int]:
    result: Counter[int] = Counter()
    for chosen in itertools.combinations(range(N), K):
        result[cut_size(frozenset(chosen), edges)] += 1
    return result


def row_horiz(mask: int) -> int:
    return sum(((mask >> c) & 1) != ((mask >> ((c + 1) % COLS)) & 1)
               for c in range(COLS))


def row_between(a: int, b: int) -> int:
    # Down edges compare column c in a to column c in b.
    # Down-right edges compare column c in a to column c+1 in b.
    return sum(((a >> c) & 1) != ((b >> c) & 1)
               for c in range(COLS)) + sum(
        ((a >> c) & 1) != ((b >> ((c + 1) % COLS)) & 1)
        for c in range(COLS)
    )


def transfer_histogram() -> Counter[int]:
    by_pop = {m: m.bit_count() for m in range(1 << COLS)}
    horizontal = {m: row_horiz(m) for m in by_pop}
    result: Counter[int] = Counter()
    for rows in itertools.product(range(1 << COLS), repeat=ROWS):
        if sum(by_pop[m] for m in rows) != K:
            continue
        boundary = sum(horizontal[m] for m in rows)
        boundary += sum(row_between(rows[i], rows[(i + 1) % ROWS])
                        for i in range(ROWS))
        result[boundary] += 1
    return result


def canonical(counter: Counter[int]) -> dict[str, int]:
    return {str(k): counter[k] for k in sorted(counter)}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()

    edges = build_edges(True)
    damaged_edges = build_edges(False)
    if len(edges) != 3 * N:
        raise SystemExit(f"unexpected edge count: {len(edges)}")
    if len({u for e in edges for u in e}) != N:
        raise SystemExit("unexpected vertex support")

    direct = direct_histogram(edges)
    transfer = transfer_histogram()
    damaged = direct_histogram(damaged_edges)
    expected_dip = {"18": 40, "20": 204, "22": 1160}
    checks = {
        "vertex_count": N,
        "edge_count": len(edges),
        "all_vertices_degree_6": all(
            sum(v in edge for edge in edges) == 6 for v in range(N)
        ),
        "half_filled_total": sum(direct.values()) == 184756,
        "direct_transfer_match": direct == transfer,
        "expected_dip_bins": {k: direct.get(int(k), 0) for k in expected_dip},
        "expected_dip_match": {
            k: direct.get(int(k), 0) == v for k, v in expected_dip.items()
        },
        "damaged_control_differs": direct != damaged,
        "damaged_same_total": sum(damaged.values()) == 184756,
    }
    if not all(checks["expected_dip_match"].values()):
        raise SystemExit(f"unexpected dip: {checks['expected_dip_bins']}")
    if not all(checks[k] for k in (
        "all_vertices_degree_6", "half_filled_total", "direct_transfer_match",
        "damaged_control_differs", "damaged_same_total")):
        raise SystemExit(f"control failure: {checks}")

    source_bytes = Path(__file__).read_bytes()
    payload = {
        "schema": "mathcase-triangular-torus-4x5-half-fill-v1",
        "graph": {
            "rows": ROWS,
            "cols": COLS,
            "directions": ["right", "down", "down-right"],
            "marked_vertices": K,
            "edges": len(edges),
        },
        "direct_histogram": canonical(direct),
        "transfer_histogram": canonical(transfer),
        "damaged_without_diagonals_histogram": canonical(damaged),
        "checks": checks,
        "source_sha256": hashlib.sha256(source_bytes).hexdigest(),
        "status": "PASS_EXACT_INDEPENDENT_TRIANGULAR_ENUMERATION",
    }
    encoded = json.dumps(payload, indent=2, sort_keys=True) + "\n"
    if args.output:
        with args.output.open("x", encoding="utf-8", newline="\n") as handle:
            handle.write(encoded)
    else:
        print(encoded, end="")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
