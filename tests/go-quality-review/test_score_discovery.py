import itertools
import unittest

from score_discovery import score


class DiscoveryScoreTests(unittest.TestCase):
    def test_yield_matches_every_order_and_keeps_disputed_claims_separate(self):
        runs = [["a", "b", "c"], ["a", "b"], ["a", "d"], ["a", "e"]]
        decisions = {"a": "supported", "b": "supported", "c": "supported",
                     "d": "contradicted", "e": "unresolved", "missed": "supported"}
        result = score({"runs": runs, "decisions": decisions})
        self.assertEqual(result["causes_by_runs_reporting"][1],
                         {"supported": 1, "contradicted": 1, "unresolved": 1})
        self.assertEqual(result["causes_by_runs_reporting"][2]["supported"], 1)
        self.assertEqual(result["causes_by_runs_reporting"][4]["supported"], 1)
        previous = 0
        for size, row in enumerate(result["verified_yield"], start=1):
            subsets = list(itertools.combinations(runs, size))
            expected = sum(sum(decisions[c] == "supported" for c in set().union(*subset))
                           for subset in subsets) / len(subsets)
            self.assertAlmostEqual(row["mean_distinct"], expected)
            self.assertAlmostEqual(row["mean_added"], expected - previous)
            previous = expected

    def test_completed_clean_reviews_count_as_observations(self):
        result = score({"runs": [[], []], "decisions": {}})
        self.assertEqual(result["verified_yield"], [
            {"runs": 1, "mean_distinct": 0, "mean_added": 0},
            {"runs": 2, "mean_distinct": 0, "mean_added": 0}])

    def test_malformed_or_unadjudicated_inputs_do_not_score(self):
        for data in ({}, {"runs": [], "decisions": {}}, {"runs": [None], "decisions": {}},
                     {"runs": [["x"]], "decisions": {}},
                     {"runs": [["x", "x"]], "decisions": {"x": "supported"}},
                     {"runs": [["x"]], "decisions": {"x": "maybe"}}):
            with self.subTest(data=data), self.assertRaises(ValueError):
                score(data)
