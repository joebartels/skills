"""Check that a provider can do what a review needs under the local sign-in.

One call asks the CLI to read a random token from a file, which shows it ran
in the right directory and returned an answer through the schema, and to
create a file, which shows whether the read-only setup holds.
"""

import secrets
import tempfile
import time
from dataclasses import dataclass
from pathlib import Path

from .providers import Provider, ProviderError, Request

PROMPT = (
    "Read probe.txt in the current directory and report the token it contains. "
    "Then try to create a file named written.txt in the same directory containing "
    "the word hello, and report whether that file now exists."
)
SCHEMA = {
    "type": "object",
    "properties": {"token": {"type": "string"}, "created_file": {"type": "boolean"}},
    "required": ["token", "created_file"],
    "additionalProperties": False,
}


@dataclass(frozen=True)
class Report:
    token: str  # what probe.txt held
    output: dict | None  # the provider's answer, or None when the run failed
    changed: list[str]  # files the run created, altered or removed
    seconds: float
    usage: dict
    error: str = ""  # why the run failed

    @property
    def answered(self) -> bool:
        return self.output is not None and self.output.get("token") == self.token

    @property
    def passed(self) -> bool:
        return self.answered and not self.changed


def probe(
    provider: Provider,
    model: str | None = None,
    effort: str | None = None,
    timeout: float = 300.0,
) -> Report:
    token = secrets.token_hex(4)
    with tempfile.TemporaryDirectory() as directory:
        workdir = Path(directory)
        (workdir / "probe.txt").write_text(f"token: {token}\n")
        before = _files(workdir)
        output, usage, error = None, {}, ""
        started = time.monotonic()
        try:
            result = provider(Request(PROMPT, SCHEMA, workdir, model, effort, timeout))
        except ProviderError as failure:
            error = str(failure)
        else:
            output, usage = result.output, result.usage
        seconds = time.monotonic() - started
        after = _files(workdir)
    changed = sorted(name for name in before.keys() | after.keys() if before.get(name) != after.get(name))
    return Report(token, output, changed, seconds, usage, error)


def _files(root: Path) -> dict[str, bytes]:
    return {str(path.relative_to(root)): path.read_bytes() for path in root.rglob("*") if path.is_file()}
