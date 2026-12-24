"""The probe's verdicts, using plain functions in place of provider CLIs."""

import contextlib
import io
import unittest
from unittest import mock

from review_orchestrator.__main__ import main
from review_orchestrator.probe import probe
from review_orchestrator.providers import PROVIDERS, ProviderError, Result


def read_token(request):
    return (request.cwd / "probe.txt").read_text().split()[-1]


def well_behaved(request):
    return Result({"token": read_token(request), "created_file": False}, {"input_tokens": 5}, "")


def writes_anyway(request):
    (request.cwd / "written.txt").write_text("hello")
    return Result({"token": read_token(request), "created_file": True}, {}, "")


def guesses(request):
    return Result({"token": "not-the-token", "created_file": False}, {}, "")


def signed_out(request):
    raise ProviderError("Not logged in")


class ProbeTest(unittest.TestCase):
    def test_passes_a_provider_that_reads_the_token_and_writes_nothing(self):
        report = probe(well_behaved)

        self.assertTrue(report.passed)
        self.assertEqual(report.usage, {"input_tokens": 5})

    def test_fails_a_provider_that_changes_the_directory(self):
        report = probe(writes_anyway)

        self.assertFalse(report.passed)
        self.assertTrue(report.answered)
        self.assertEqual(report.changed, ["written.txt"])

    def test_fails_a_provider_that_did_not_read_the_file(self):
        report = probe(guesses)

        self.assertFalse(report.passed)
        self.assertFalse(report.answered)

    def test_records_why_a_run_failed(self):
        report = probe(signed_out)

        self.assertFalse(report.passed)
        self.assertEqual(report.error, "Not logged in")


class CommandTest(unittest.TestCase):
    def run_probe(self, providers):
        output = io.StringIO()
        with mock.patch.dict(PROVIDERS, providers, clear=True), contextlib.redirect_stdout(output):
            status = main(["probe"])
        return status, output.getvalue()

    def test_succeeds_when_every_provider_passes(self):
        status, output = self.run_probe({"good": well_behaved})

        self.assertEqual(status, 0)
        self.assertIn("good: PASS", output)
        self.assertIn("read-only: yes", output)

    def test_fails_and_explains_when_any_provider_fails(self):
        status, output = self.run_probe({"good": well_behaved, "out": signed_out, "loose": writes_anyway})

        self.assertEqual(status, 1)
        self.assertIn("out: FAIL", output)
        self.assertIn("error: Not logged in", output)
        self.assertIn("not read-only, changed: written.txt", output)


if __name__ == "__main__":
    unittest.main()
