"""Each provider against a stand-in executable that behaves like its CLI."""

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from review_orchestrator.providers import ProviderError, Request, agy, claude, codex

SCHEMA = {
    "type": "object",
    "properties": {"token": {"type": "string"}},
    "required": ["token"],
    "additionalProperties": False,
}

# Every stand-in records its arguments next to itself before acting.
PREAMBLE = f"""#!{sys.executable}
import json, sys, time
from pathlib import Path
args = sys.argv[1:]
Path(__file__).with_suffix(".args").write_text(json.dumps(args))
"""


class ProviderTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.bin = Path(directory.name)
        path = mock.patch.dict(os.environ, {"PATH": f"{self.bin}{os.pathsep}{os.environ['PATH']}"})
        path.start()
        self.addCleanup(path.stop)
        self.request = Request("find the token", SCHEMA, self.bin, model="some-model", effort="high")

    def install(self, name, body):
        executable = self.bin / name
        executable.write_text(PREAMBLE + body)
        executable.chmod(0o755)

    def args(self, name):
        return json.loads((self.bin / f"{name}.args").read_text())

    def assert_follows(self, args, flag, value):
        self.assertEqual(args[args.index(flag) + 1], value)


class ClaudeTest(ProviderTest):
    def test_returns_the_structured_answer_from_a_read_only_run(self):
        self.install("claude", """print(json.dumps({
            "is_error": False, "result": "done",
            "structured_output": {"token": "abc"}, "usage": {"input_tokens": 7}}))""")

        result = claude(self.request)

        self.assertEqual(result.output, {"token": "abc"})
        self.assertEqual(result.usage, {"input_tokens": 7})
        args = self.args("claude")
        self.assertIn("--restricted", args)
        self.assert_follows(args, "--tools", "Read,Glob,Grep")
        self.assert_follows(args, "--model", "some-model")
        self.assert_follows(args, "--effort", "high")
        self.assertEqual(json.loads(args[args.index("--json-schema") + 1]), SCHEMA)
        self.assertEqual(args[-1], "find the token")

    def test_reports_the_reason_claude_gives_for_a_failed_run(self):
        # Shape observed from Claude Code 2.1.358 without a sign-in.
        self.install("claude", """print(json.dumps({
            "is_error": True, "subtype": "success", "result": "Authentication error", "usage": {}}))
sys.exit(1)""")

        with self.assertRaisesRegex(ProviderError, "Authentication error"):
            claude(self.request)

    def test_omits_model_options_left_to_the_cli_default(self):
        self.install("claude", 'print(json.dumps({"structured_output": {"token": "abc"}}))')

        claude(Request("find the token", SCHEMA, self.bin))

        self.assertNotIn("--model", self.args("claude"))
        self.assertNotIn("--effort", self.args("claude"))


class CodexTest(ProviderTest):
    def test_returns_the_last_message_and_the_turn_usage(self):
        self.install("codex", """schema = json.loads(Path(args[args.index("--output-schema") + 1]).read_text())
Path(args[args.index("--output-last-message") + 1]).write_text(json.dumps({"token": schema["required"][0]}))
print(json.dumps({"type": "thread.started"}))
print(json.dumps({"type": "turn.completed", "usage": {"input_tokens": 9, "output_tokens": 2}}))""")

        result = codex(self.request)

        self.assertEqual(result.output, {"token": "token"})
        self.assertEqual(result.usage, {"input_tokens": 9, "output_tokens": 2})
        args = self.args("codex")
        self.assertEqual(args[0], "exec")
        self.assert_follows(args, "--sandbox", "read-only")
        self.assert_follows(args, "--model", "some-model")
        self.assertEqual(args[-1], "find the token")

    def test_reports_what_codex_printed_when_it_is_not_signed_in(self):
        # Message observed from codex-cli 0.180.0 without a sign-in.
        self.install("codex", """print("Error: Not logged in. Run `codex login` or set CODEX_API_KEY.", file=sys.stderr)
sys.exit(1)""")

        with self.assertRaisesRegex(ProviderError, "Not logged in"):
            codex(self.request)


class AgyTest(ProviderTest):
    def test_returns_the_structured_answer_from_default_mode(self):
        self.install("agy", """print(json.dumps({
            "status": "SUCCESS", "response": "{}",
            "structured_output": {"token": "abc"}, "usage": {"total_tokens": 11}}))""")

        result = agy(self.request)

        self.assertEqual(result.output, {"token": "abc"})
        self.assertEqual(result.usage, {"total_tokens": 11})
        args = self.args("agy")
        self.assert_follows(args, "--print", "find the token")
        self.assert_follows(args, "--mode", "default")
        self.assertEqual(json.loads(args[args.index("--json-schema") + 1]), SCHEMA)

    def test_reports_the_error_of_an_unsuccessful_run(self):
        self.install("agy", """print(json.dumps({"status": "ERROR", "error": "unknown model"}))
sys.exit(1)""")

        with self.assertRaisesRegex(ProviderError, "unknown model"):
            agy(self.request)


class RunTest(ProviderTest):
    def test_names_a_cli_that_is_not_installed(self):
        with mock.patch.dict(os.environ, {"PATH": str(self.bin)}):
            with self.assertRaisesRegex(ProviderError, "codex is not installed"):
                codex(self.request)

    def test_gives_up_on_a_cli_that_does_not_answer_in_time(self):
        self.install("agy", "time.sleep(30)")

        with self.assertRaisesRegex(ProviderError, "no answer within 0.2s"):
            agy(Request("find the token", SCHEMA, self.bin, timeout=0.2))

    def test_reports_output_that_is_not_the_expected_json(self):
        self.install("claude", 'print("Welcome to the interactive setup")')

        with self.assertRaisesRegex(ProviderError, "interactive setup"):
            claude(self.request)


if __name__ == "__main__":
    unittest.main()
