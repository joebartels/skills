# Review orchestrator

A command-line tool that runs code reviews across models from several vendors. Every model is reached through [OpenCode](https://opencode.ai/docs/build/client): the tool is a client of the OpenCode service that already runs in the background on your machine, so it uses the sign-ins and API keys you have there. A model id of the form `provider/model` is all that selects a vendor, and `provider/model#variant` also picks a reasoning effort.

It needs OpenCode 2 and Node.js 22.18 or later, which runs the TypeScript sources directly, so there is no build step.

## Set up

```sh
cd review-orchestrator
npm install
opencode models
```

There is nothing to sign in to separately. `opencode models` lists the model ids your sign-ins give, and `opencode auth login` adds a provider. A Claude subscription appears as `claude-agent/...`, while `anthropic/...` needs an Anthropic API key.

## Check the models

```sh
node src/bin.ts probe <provider/model>...
```

The probe makes one small call per model in an empty temporary directory. It asks the model to read a random token from a file and then to create a file. A model passes when it returns the token through the JSON schema and leaves the directory unchanged. The report also shows the elapsed time, the token usage and the cost. The command exits non-zero when any model fails.

## Review a change

Name the model for each role in a JSON file:

```json
{
  "investigators": ["<provider/model#variant>"],
  "verifier": "<provider/model#variant>",
  "report": ["block", "advise"]
}
```

Then run the review from inside the repository that holds the change:

```sh
node <path to>/review-orchestrator/src/bin.ts review --config <file> --base main
```

It reviews the commits from the merge base of `--base` up to `--head`, which defaults to `HEAD`. Uncommitted edits are not part of the review. The stages are in [review.ts](src/review.ts), wired together as a LangGraph graph in [graph.ts](src/graph.ts):

1. **Freeze.** Resolve both commits and check out the head in a temporary worktree.
2. **Investigate.** Each investigator reads the checkout and returns claims, each with quoted evidence.
3. **Pool.** Code looks up every quote in the cited file, corrects its line number, and drops a claim whose quote is not there.
4. **Verify.** The verifier, which does not see who made a claim, returns one verdict for each: `block`, `advise`, `reject`, `duplicate` or `hold`.
5. **Reconcile.** Code attaches the verdicts. A claim that is held or has no usable verdict makes the review incomplete.

The command prints a Markdown report and writes it with `review.json`, which lists every claim and its verdict, to `review-orchestrator/` inside the git directory, or to `--out`. `report` chooses which verdicts the Markdown shows as findings, and defaults to both. The command exits 0 for a complete review, whatever it found, and 1 when the review is incomplete or a model failed.

Each model answer is saved under `steps/` in that directory, keyed by the commit, the prompt, the schema and the model. A rerun with the same inputs replays the saved answers, so it reproduces the report exactly and calls no model. Changing only the verifier reuses the saved investigation. The prompts are in [prompts/](prompts).

## How a call is constrained

Every call runs in a session of its own whose permissions deny everything except the `read`, `glob` and `grep` tools. OpenCode's own defaults are not read-only: a session may edit files and run commands. The session is removed when the call ends, so reviews do not pile up in your session list.

OpenCode has no schema option for a reply. The tool puts the JSON schema in the prompt, checks the answer against it, and has the model correct an answer that does not match, at most twice.

A session loads the OpenCode config of the directory it runs in, as OpenCode always does. Review only repositories whose `opencode.json` and `.opencode/` you would trust in OpenCode itself.

## Develop

```sh
npm run check
npm test
```

`check` type-checks with `tsc`, and `test` uses Node's built-in runner. The tests of the OpenCode call start a separate OpenCode service with its own data directory and a scripted model on a local port, so they need no sign-in and do not touch your sessions. They are skipped when the `opencode` command is not installed. The review stages are tested against a scripted function. The one call to a model is `opencode` in [opencode.ts](src/opencode.ts).
