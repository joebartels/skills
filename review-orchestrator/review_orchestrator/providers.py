"""Run one read-only task with a schema-constrained answer on a vendor's headless CLI.

A subscription sign-in works only through its vendor's own CLI, so every
provider is a subprocess call. Each provider is a function named after the
executable it runs.
"""

import json
import shutil
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Callable


class ProviderError(Exception):
    """The CLI did not produce an answer matching the schema."""


@dataclass(frozen=True)
class Request:
    prompt: str
    # JSON Schema of the answer. Codex accepts only objects that require every
    # property and set additionalProperties to false.
    schema: dict
    cwd: Path  # the directory the agent works in and may read
    model: str | None = None  # None leaves the CLI's own default
    effort: str | None = None
    timeout: float = 600.0


@dataclass(frozen=True)
class Result:
    output: dict
    usage: dict  # token counts as the CLI reported them; field names differ by provider
    raw: str  # the CLI's stdout


Provider = Callable[[Request], Result]


def claude(request: Request) -> Result:
    process = _run(
        [
            "claude", "--print", "--output-format", "json",
            # Restricted mode drops the command-running tools and ignores user and
            # project settings; the tool list then leaves nothing that can write.
            "--restricted", "--tools", "Read,Glob,Grep",
            "--strict-mcp-config", "--no-session-persistence",
            *_model_options(request),
            "--json-schema", json.dumps(request.schema),
            request.prompt,
        ],
        request,
    )
    envelope = _envelope(process)
    if envelope.get("is_error") or "structured_output" not in envelope:
        raise ProviderError(envelope.get("result") or _detail(process))
    return Result(envelope["structured_output"], envelope.get("usage") or {}, process.stdout)


def codex(request: Request) -> Result:
    with tempfile.TemporaryDirectory() as scratch:
        schema, answer = Path(scratch, "schema.json"), Path(scratch, "answer.json")
        schema.write_text(json.dumps(request.schema))
        process = _run(
            [
                "codex", "exec", "--json", "--ephemeral", "--ignore-user-config",
                "--skip-git-repo-check", "--sandbox", "read-only",
                *_model_options(request),
                "--output-schema", str(schema),
                "--output-last-message", str(answer),
                request.prompt,
            ],
            request,
        )
        try:
            output = json.loads(answer.read_text())
        except (OSError, json.JSONDecodeError):
            output = None
    if process.returncode or not isinstance(output, dict):
        raise ProviderError(_detail(process))
    return Result(output, _codex_usage(process.stdout), process.stdout)


def agy(request: Request) -> Result:
    process = _run(
        [
            "agy", "--print", request.prompt, "--output-format", "json",
            # Default mode asks before every edit and command. A headless run
            # cannot answer, so the CLI denies them and carries on.
            "--mode", "default",
            *_model_options(request),
            "--json-schema", json.dumps(request.schema),
        ],
        request,
    )
    envelope = _envelope(process)
    if envelope.get("status") != "SUCCESS" or "structured_output" not in envelope:
        raise ProviderError(str(envelope.get("error") or envelope.get("response") or _detail(process)))
    return Result(envelope["structured_output"], envelope.get("usage") or {}, process.stdout)


PROVIDERS: dict[str, Provider] = {"claude": claude, "codex": codex, "agy": agy}


def _run(argv: list[str], request: Request) -> subprocess.CompletedProcess:
    if not shutil.which(argv[0]):
        raise ProviderError(f"{argv[0]} is not installed or not on PATH")
    try:
        return subprocess.run(
            argv,
            cwd=request.cwd,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            timeout=request.timeout,
        )
    except subprocess.TimeoutExpired:
        raise ProviderError(f"{argv[0]} gave no answer within {request.timeout:g}s") from None


def _model_options(request: Request) -> list[str]:
    options = (("--model", request.model), ("--effort", request.effort))
    return [part for flag, value in options if value for part in (flag, value)]


def _envelope(process: subprocess.CompletedProcess) -> dict:
    """The single JSON object a CLI prints, which it also does when the run fails."""
    try:
        envelope = json.loads(process.stdout)
    except json.JSONDecodeError:
        envelope = None
    if not isinstance(envelope, dict):
        raise ProviderError(_detail(process))
    return envelope


def _detail(process: subprocess.CompletedProcess) -> str:
    text = (process.stderr or process.stdout).strip()
    return text[-500:] or f"{process.args[0]} exited with status {process.returncode}"


def _codex_usage(events: str) -> dict:
    """Token counts from the last completed turn of Codex's JSONL event stream."""
    usage = {}
    for line in events.splitlines():
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(event, dict) and event.get("type") == "turn.completed":
            usage = event.get("usage") or usage
    return usage
