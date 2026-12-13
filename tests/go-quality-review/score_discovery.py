"""Measure verified discovery yield across completed reviews of one fixed packet."""

import argparse
from collections import Counter
import json
from math import comb
from pathlib import Path


VERDICTS = ("supported", "contradicted", "unresolved")


def score(data):
    if not isinstance(data, dict) or not isinstance(data.get("decisions"), dict):
        raise ValueError("expected a decisions object mapping cause IDs to evidence verdicts")
    decisions = data["decisions"]
    if any(not isinstance(key, str) or not key.strip() or verdict not in VERDICTS
           for key, verdict in decisions.items()):
        raise ValueError("each cause needs a nonempty ID and a recognized evidence verdict")
    runs = data.get("runs")
    if not isinstance(runs, list) or not runs:
        raise ValueError("runs must contain at least one completed review")

    appearances = Counter()
    for index, run in enumerate(runs, start=1):
        if not isinstance(run, list) or any(not isinstance(c, str) or c not in decisions for c in run):
            raise ValueError(f"run {index} must be a list of adjudicated cause IDs")
        if len(set(run)) != len(run):
            raise ValueError(f"duplicate cause in run {index}")
        appearances.update(run)

    n = len(runs)
    by_count = {i: dict.fromkeys(VERDICTS, 0) for i in range(1, n + 1)}
    for cause, count in appearances.items():
        by_count[count][decisions[cause]] += 1

    verified_yield = []
    previous = 0
    for size in range(1, n + 1):
        # A subset misses a cause only if every selected run missed it.
        # Sum each supported cause's probability of appearing at least once.
        subsets = comb(n, size)
        total = sum(row["supported"] * (subsets - comb(n - count, size))
                    for count, row in by_count.items()) / subsets
        verified_yield.append({"runs": size, "mean_distinct": total, "mean_added": total - previous})
        previous = total
    return {"causes_by_runs_reporting": by_count, "verified_yield": verified_yield}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(score(json.loads(args.input.read_text())), indent=2))
    except (ValueError, OSError) as error:
        parser.exit(2, f"{error}\n")
