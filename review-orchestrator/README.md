# Review orchestrator

A command-line tool that runs code reviews through the Claude and ChatGPT subscriptions and a Gemini API key. A subscription sign-in is not valid for direct API calls, so each model is reached through a headless coding agent that holds the sign-in.

| Provider | Agent | Set up once with |
| --- | --- | --- |
| `claude` | [Claude Code](https://code.claude.com/docs/en/headless) | `claude setup-token`, then export `CLAUDE_CODE_OAUTH_TOKEN`, or `/login` |
| `codex` | [Codex](https://learn.chatgpt.com/docs/non-interactive-mode) | `codex login` |
| `gemini` | [Gemini CLI](https://geminicli.com/docs/cli/trusted-folders/#headless-and-automated-environments) | `GEMINI_API_KEY`, with API-key auth selected in its settings |
| `opencode` | [OpenCode](https://opencode.ai/docs/providers) | `/connect` for each provider: Claude Agent, OpenAI with ChatGPT sign-in, Google with a Gemini API key |

`claude`, `codex` and `gemini` call one vendor each. `opencode` reaches any provider connected to it, chosen by a model id of the form `provider/model`; `opencode models` lists the ids.

It needs Node.js 22.18 or later, which runs the TypeScript sources directly, so there is no build step.

## Check the providers

```sh
cd review-orchestrator
npm install
node src/bin.ts probe --provider claude codex gemini
node src/bin.ts probe --provider opencode --model <provider/model> --effort high
```

The probe makes one small call per provider in an empty temporary directory. It asks the agent to read a random token from a file and then to create a file. A provider passes when it returns the token through the JSON schema and leaves the directory unchanged. The report also shows the agent's version, the elapsed time and the token usage it returned. The command exits non-zero when any provider fails.

Every provider runs read-only: Claude Code in restricted mode with only its read and search tools, Codex in its read-only sandbox, Gemini CLI in default approval mode, where a headless run gets no tool that needs approval, and OpenCode with every permission denied except reading. OpenCode's own defaults are not read-only: a headless run may edit files and run commands.

Gemini CLI cannot enforce a schema and has no effort option. Its adapter puts the schema in the prompt and accepts the answer only when it parses as a JSON object.

When OpenCode reports only "Unexpected server error", the model id is usually unknown or its provider is not connected.

## Develop

```sh
npm run check
npm test
```

`check` type-checks with `tsc`, and `test` uses Node's built-in runner. The tests replace each agent with a stand-in executable, so they need no sign-in. A provider is a function from `Request` to `Result` in [providers.ts](src/providers.ts).
