---
name: multi-model-review
description: Get an independent review of a committed change from several models at once, through the bundled review-orchestrator CLI and the user's OpenCode sign-ins, then act on its findings. Use before opening or merging a pull request, or when asked for a second opinion or a multi-model review of a branch; not for reviewing code yourself, and not for uncommitted edits.
---

# Multi-model review

Run the bundled command-line tool to have each configured model review a committed change on its own, then act on the one report it returns. The reviewers only read the code. Each rates its own findings, and findings that different reviewers place within three lines of each other are merged.

The tool is in `cli/` beside this file. Resolve every `cli/` path below relative to this skill and pass it as an absolute path, because the command runs from the repository under review.

## Before the first review

1. Check the requirements: Node.js 22.18 or later (`node --version`) and OpenCode 2 (`opencode --version`), signed in to the providers whose models will review. The tool uses those sign-ins through OpenCode's background service and needs none of its own.
2. Install the tool's dependencies once, when `cli/node_modules` is missing: `npm ci --omit=dev --prefix /absolute/path/to/multi-model-review/cli`. An updated plugin is a new copy and needs this again.
3. Find the config. Use the file the user names, or `code-review-config.json` in the repository root. It lists the reviewer models:

   ```json
   { "reviewers": ["<provider/model#variant>", "<provider/model#variant>"] }
   ```

   When there is none, ask the user which models to use and write the file. Do not choose for them: every review spends their quota. `opencode models` lists the ids their sign-ins give, `#variant` picks a reasoning effort, and two reviewers from different vendors find more than either alone. Check new ids with `node /absolute/path/to/multi-model-review/cli/src/bin.ts probe <provider/model#variant>...`.

Read the tool's [guide](cli/README.md) when a review needs dependency sources (`prepare`), another output folder, or an explanation of how a call is constrained.

## Run the review

1. Commit the change. The review covers the commits from the merge base of `--base` up to `HEAD`, and uncommitted edits are not part of it.
2. From inside the repository, run:

   ```sh
   node /absolute/path/to/multi-model-review/cli/src/bin.ts review --config code-review-config.json --base <base branch>
   ```

   Allow it ten minutes or more: each reviewer reads the checkout, and a large change takes longer. Run it once and wait. Progress goes to standard error, one line per stage.
3. Read the Markdown report on standard output. It is also saved as `review.md`, with every claim in `review.json`, under `review-orchestrator/` in the git directory.

Exit status 0 means every reviewer answered, whatever they found. Status 1 means the review is incomplete or failed: report the reason the tool printed, and never present an incomplete review as a clean one. A rerun on the same commit replays the saved answers and calls no model, so it is how to see a report again, not how to get a second opinion.

## Act on the report

Each finding has a verdict, the lines that show the problem, the trigger, and the consequence with the smallest correction.

- `block`: a reviewer judged that the change causes a concrete failure on a supported path, opens a security hole, or adds a test that does not prove what it claims. Fix it before the change merges, or tell the user why it should stand.
- `advise`: worth the author's attention, and yours to judge. Tell the user which ones you leave and why.

Confirm a finding before changing code for it. Read the cited lines and their callers, and reproduce the failure with a test when that is cheap, because the reviewers read the code without running it. When a finding is wrong, say so with the evidence and leave the code alone.

After fixing, commit and run the review again: a new commit gets a fresh review. Stop when no `block` finding remains, and do not loop on advice. Tell the user how many reviews ran, what was fixed, and what was left.
