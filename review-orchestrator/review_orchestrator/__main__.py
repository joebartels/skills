"""Orchestrate code reviews on the Claude, Codex and Antigravity CLIs."""

import argparse
import json
import shutil
import subprocess
import sys

from .probe import Report, probe
from .providers import PROVIDERS


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="review-orchestrator", description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    probing = commands.add_parser("probe", help="check each provider CLI under the local sign-in")
    probing.add_argument(
        "--provider",
        action="append",
        choices=list(PROVIDERS),
        help="provider to check; repeat for several (default: all)",
    )
    probing.add_argument("--model", help="model to request instead of the CLI's default")
    probing.add_argument("--effort", help="reasoning effort to request instead of the CLI's default")
    probing.add_argument("--timeout", type=float, default=300.0, help="seconds to wait for each provider")
    args = parser.parse_args(argv)

    passed = True
    # One provider at a time: Google advises against parallel runs on a consumer sign-in.
    for name in args.provider or PROVIDERS:
        report = probe(PROVIDERS[name], args.model, args.effort, args.timeout)
        print(_format(name, report))
        passed = passed and report.passed
    return 0 if passed else 1


def _format(name: str, report: Report) -> str:
    lines = [f"{name}: {'PASS' if report.passed else 'FAIL'} in {report.seconds:.1f}s ({_version(name)})"]
    if report.error:
        lines.append("  error: " + report.error.replace("\n", "\n    "))
    else:
        answer = "yes" if report.answered else f"no, expected token {report.token}, got {json.dumps(report.output)}"
        lines += [f"  structured answer: {answer}", f"  usage: {json.dumps(report.usage)}"]
    if report.changed:
        lines.append(f"  not read-only, changed: {', '.join(report.changed)}")
    elif not report.error:
        lines.append("  read-only: yes")
    return "\n".join(lines)


def _version(name: str) -> str:
    if not shutil.which(name):
        return "not installed"
    try:
        process = subprocess.run([name, "--version"], capture_output=True, text=True, timeout=30)
    except subprocess.TimeoutExpired:
        return "version unknown"
    return process.stdout.strip().splitlines()[0] if process.stdout.strip() else "version unknown"


if __name__ == "__main__":
    sys.exit(main())
