# Review orchestrator

A command-line tool that runs code reviews across models from several vendors. Every model is reached through [OpenCode](https://opencode.ai/docs/providers), which holds the sign-ins and API keys, so a model id of the form `provider/model` is all that selects a vendor.

It needs OpenCode on `PATH` and Node.js 22.18 or later, which runs the TypeScript sources directly, so there is no build step.

## Set up

Connect each provider once with `/connect` inside `opencode`, for example Claude Agent for a Claude subscription, OpenAI with the ChatGPT sign-in, and Google with a Gemini API key. `opencode models` lists the model ids that are then available.

## Check the models

```sh
cd review-orchestrator
npm install
node src/bin.ts probe <provider/model>... [--effort <level>]
```

The probe makes one small call per model in an empty temporary directory. It asks the model to read a random token from a file and then to create a file. A model passes when it returns the token through the JSON schema and leaves the directory unchanged. The report also shows the elapsed time and the token usage. The command exits non-zero when any model fails.

Every call runs with all OpenCode permissions denied except reading. OpenCode's own defaults are not read-only: a headless run may edit files and run commands.

When OpenCode reports only "Unexpected server error", the model id is usually unknown or its provider is not connected.

## Develop

```sh
npm run check
npm test
```

`check` type-checks with `tsc`, and `test` uses Node's built-in runner. The tests replace OpenCode with a stand-in executable, so they need no sign-in. The one call to a model is `opencode` in [opencode.ts](src/opencode.ts).
