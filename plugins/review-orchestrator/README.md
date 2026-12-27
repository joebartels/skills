# Review orchestrator

One skill, [multi-model-review](skills/multi-model-review/SKILL.md), and the command-line tool it runs. The tool has each configured model review a committed change on its own through [OpenCode](https://opencode.ai/docs/build/client), merges what they find into one report, and the skill tells an agent how to run it and act on the findings.

It needs Node.js 22.18 or later and OpenCode 2 with your own sign-ins. Nothing else is signed in, and the models only read the code.

The tool's [guide](skills/multi-model-review/cli/README.md) covers its commands, the config file, and the `eval` command that scores a config against a benchmark of known issues.

## Use and develop

Load locally with `claude --plugin-dir ./plugins/review-orchestrator` and invoke `/review-orchestrator:multi-model-review`. See the [repository guide](../../README.md) for installation in Claude Code, Codex and OpenCode.

The tool ships inside the skill's directory, so that an installed copy has it. Type-check and test it from `skills/multi-model-review/cli` with `npm ci && npm run check && npm test`.
