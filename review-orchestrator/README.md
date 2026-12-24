# Review orchestrator

A command-line tool that runs code reviews through the Claude, ChatGPT and Google AI subscriptions. Each subscription is reached through its vendor's own headless CLI, because a subscription sign-in is not valid for direct API calls.

| Provider | CLI | Sign in once with |
| --- | --- | --- |
| `claude` | [Claude Code](https://code.claude.com/docs/en/headless) | `claude setup-token`, then export `CLAUDE_CODE_OAUTH_TOKEN`, or `/login` |
| `codex` | [Codex](https://learn.chatgpt.com/docs/non-interactive-mode) | `codex login` |
| `agy` | [Antigravity](https://antigravity.google/docs/cli/headless/) | an interactive `agy` session |

It needs Node.js 22.18 or later, which runs the TypeScript sources directly, so there is no build step.

## Check the providers

```sh
cd review-orchestrator
npm install
node src/bin.ts probe
node src/bin.ts probe --provider codex --model <model> --effort high
```

The probe makes one small call per provider, one provider at a time, in an empty temporary directory. It asks the CLI to read a random token from a file and then to create a file. A provider passes when it returns the token through the JSON schema and leaves the directory unchanged. The report also shows the CLI version, the elapsed time and the token usage fields the CLI returned. The command exits non-zero when any provider fails.

Every provider runs read-only: Claude in restricted mode with only its read and search tools, Codex in its read-only sandbox, and Antigravity in default mode, where a headless run cannot approve edits or commands.

## Develop

```sh
npm run check
npm test
```

`check` type-checks with `tsc`, and `test` uses Node's built-in runner. The tests replace each CLI with a stand-in executable, so they need no sign-in. A provider is a function from `Request` to `Result` in [providers.ts](src/providers.ts).
