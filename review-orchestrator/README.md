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

Or leave the verifier out and let each model rate its own claims:

```json
{
  "reviewers": ["<provider/model#variant>", "<provider/model#variant>"],
  "validator": "<provider/model#variant>"
}
```

The validator is optional. It reads the reviewers' findings and drops the ones that are not worth the author's time.

The models read only the checkout. To let them read the sources of dependencies too, add commands that fetch them into the checkout:

```json
{ "prepare": ["go mod vendor"] }
```

Each command runs in a shell with your rights, in the temporary checkout of the change under review, before any model starts. Use commands that fetch and do not run the change's own code. The models are told which commands ran.

Then run the review from inside the repository that holds the change:

```sh
node <path to>/review-orchestrator/src/bin.ts review --config <file> --base main
```

It reviews the commits from the merge base of `--base` up to `--head`, which defaults to `HEAD`. Uncommitted edits are not part of the review, and the command fails when there is no change between the two. The stages are in [review.ts](src/review.ts), wired together as a LangGraph graph in [graph.ts](src/graph.ts):

1. **Freeze.** Resolve both commits and check out the head in a temporary worktree. The reviewers get the diff and the commit messages as the author's account of the change. Lockfiles, and files that `.gitattributes` marks `linguist-generated` or `-diff`, are named but left out of the diff.
2. **Investigate.** Each investigator reads the checkout and returns claims, each with quoted evidence.
3. **Pool.** Code looks up every quote in the cited file, corrects its line number, and drops a claim whose quote is not there.
4. **Verify.** The verifier, which does not see who made a claim, returns one verdict for each: `block`, `advise`, `reject`, `duplicate` or `hold`.
5. **Reconcile.** Code attaches the verdicts. A claim that is held or has no usable verdict makes the review incomplete. So does an investigator that fails, while the claims of the others are kept.

With `reviewers`, steps 2 and 4 change. Each reviewer rates its own claims `blocking` or `advice`, and code merges them: claims that different reviewers anchor in one file within three lines of each other become one finding, which blocks when any of them does. The validator then sees the findings without their ratings or their reviewers. It can only drop a finding, and one it does not mention stands.

While it runs, the command prints one line per stage to standard error: the claims of each investigator, how many survived pooling, and the verdicts. It then prints a Markdown report and writes it with `review.json`, which lists every claim and its verdict, to `review-orchestrator/` inside the git directory, or to `--out`. `report` chooses which verdicts the Markdown shows as findings, and defaults to both. The command exits 0 for a complete review, whatever it found, and 1 when the review is incomplete or a model failed.

Each model answer is saved under `steps/` in that directory, keyed by the commit, the prompt, the schema and the model. A rerun with the same inputs replays the saved answers, so it reproduces the report exactly and calls no model. Changing only the verifier reuses the saved investigation. The prompts are in [prompts/](prompts): `investigate.md` and `verify.md` for the two roles, and `review.md` and `validate.md` for reviewers and their validator.

## Compare configs

`eval` scores configs against a benchmark: a JSON file of changes, each frozen at two commits, with the issues that people found in it.

```json
{
  "cases": [
    {
      "id": "shop-12-review",
      "repo": "<owner>/<name>",
      "base": "<commit>",
      "head": "<commit>",
      "group": "tuning",
      "quick": true,
      "issues": [
        {
          "id": "r1",
          "summary": "Totals no longer multiply by quantity, so orders are undercharged.",
          "status": "confirmed",
          "severity": "blocking",
          "file": "total.js",
          "line": 3
        }
      ]
    }
  ]
}
```

`repo` is a GitHub repository, or a URL that git can fetch from. An issue with the status `confirmed` is one to find, and its `severity` is `blocking` or `advice`. The statuses `declined` and `false` mark a known wrong finding, and any other status is not scored. A case with no confirmed issue is a clean case. An optional `title` tells the reviewers what the change is for. Other fields are ignored.

```sh
node src/bin.ts eval --cases <file> --grader <provider/model#variant> --config <file>...
```

`--quick` and `--group <name>` select cases, and `--runs <count>` reviews each case several times, because one case can give different findings each time. Tune prompts and configs on one group, and keep another to confirm a finished change.

Each config reviews every selected case. The command fetches only the two commits of a case, so later fixes are not on disk. The grader model then matches each claim to a known issue without seeing verdicts or statuses, and code counts the rest. The scorecard has one column per config:

- reviews completed
- blocking issues that an investigator claimed, that reached the report, and that the report marked blocking
- advice issues found, and how many of them were marked blocking
- findings reported, how many are known to be wrong, and how many nobody has checked, each with its count of blocking findings
- clean reviews with a blocking finding
- tokens, including those read from the provider's cache, and cost of the reviews

A finding that matches no known issue is unchecked, not wrong. The command prints one line per review while it runs, then the scorecard. It writes the scorecard to `eval.md` with a list of missed issues and unchecked findings, and every review to `eval.json`. Both go to `results/` beside the cases file, or to `--out`, next to the saved steps and the fetched commits. A rerun replays the saved steps, so adding a config calls models only for what is new. Use the same grader for every config you compare. The command exits 1 when any review failed, and a failed review still counts against its config.

A commit that is already in `results/repositories/` is not fetched again, so one that is on no branch can be fetched there from a bundle first.

## How a call is constrained

Every call runs in a session of its own whose permissions deny everything except the `read`, `glob` and `grep` tools. OpenCode's own defaults are not read-only: a session may edit files and run commands. The session is removed when the call ends, so reviews do not pile up in your session list.

OpenCode has no schema option for a reply. The tool puts the JSON schema in the prompt, checks the answer against it, and has the model correct an answer that does not match, at most twice.

A session loads the OpenCode config of the directory it runs in, as OpenCode always does. Review only repositories whose `opencode.json` and `.opencode/` you would trust in OpenCode itself.

## Develop

```sh
npm run check
npm test
```

`check` type-checks with `tsc`, and `test` uses Node's built-in runner. The tests of the OpenCode call start a separate OpenCode service with its own data directory and a scripted model on a local port, so they need no sign-in and do not touch your sessions. They are skipped when the `opencode` command is not installed. The review stages and the scoring are tested against a scripted function. The one call to a model is `opencode` in [opencode.ts](src/opencode.ts).
