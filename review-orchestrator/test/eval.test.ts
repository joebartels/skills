// Scoring configs against a benchmark, with a scripted function in place of the models.

import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test, type TestContext } from "node:test";

import { main } from "../src/cli.ts";
import type { Case } from "../src/eval.ts";
import { type Agent, type JsonObject, OpencodeError, type Request } from "../src/opencode.ts";
import { git } from "../src/target.ts";

const QUANTITY = {
  title: "Totals ignore quantity",
  evidence: [{ file: "total.js", line: 3, quote: "sum += item.price;" }],
  trigger: "an item with quantity 2",
  consequence: "the customer is undercharged",
  contrary_evidence: "none",
  uncertainty: "none",
};
const FLOATS = { ...QUANTITY, title: "Prices are summed as floats", evidence: [{ file: "total.js", line: 2, quote: "let sum = 0;" }] };
const NAMING = { ...QUANTITY, title: "The name sum is vague", evidence: [{ file: "total.js", line: 2, quote: "let sum = 0;" }] };

const ISSUES: Case["issues"] = [
  { id: "quantity", summary: "total.js no longer multiplies by quantity, so orders are undercharged.", status: "confirmed", severity: "blocking" },
  { id: "floats", summary: "Summing prices as numbers loses cents.", status: "false", severity: "advice" },
];

let directory: string;
let benchmark: { cases: Case[] };

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "review-orchestrator-test-"));
  const repository = join(directory, "shop");
  const commit = async (content: string) => {
    await writeFile(join(repository, "total.js"), content);
    await git(repository, "add", ".");
    await git(repository, "-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", "commit", "-qm", "change");
    return (await git(repository, "rev-parse", "HEAD")).trim();
  };
  await git(directory, "init", "-q", "-b", "main", repository);
  // Like GitHub, let a commit be fetched by its ID even when no branch points at it.
  await git(repository, "config", "uploadpack.allowAnySHA1InWant", "true");
  const base = await commit("export const total = (items) => {\n  let sum = 0;\n  for (const item of items) sum += item.price * item.quantity;\n  return sum;\n};\n");
  const broken = await commit("export const total = (items) => {\n  let sum = 0;\n  for (const item of items) sum += item.price;\n  return sum;\n};\n");
  const harmless = await commit("export const total = (items) => {\n  let sum = 0;\n  for (const item of items) sum += item.price;\n  return sum;\n};\n// Sums prices.\n");
  const repo = `file://${repository}`;
  benchmark = {
    cases: [
      { id: "broken", repo, base, head: broken, group: "tuning", quick: true, issues: ISSUES },
      { id: "harmless", repo, base: broken, head: harmless, group: "held_back", quick: false, issues: [] },
    ],
  };
  await writeFile(join(directory, "careful.json"), JSON.stringify({ investigators: ["fake/finder"], verifier: "fake/careful" }));
  await writeFile(join(directory, "lax.json"), JSON.stringify({ investigators: ["fake/finder"], verifier: "fake/lax" }));
});

afterEach(() => rm(directory, { recursive: true, force: true }));

/**
 * Plays every role. The investigator claims the issue, a known wrong finding and a nit in the
 * broken case, in that order, and a nit in the harmless one. The careful verifier blocks only
 * the issue, and the lax one blocks everything. The matcher knows which claim is which.
 */
function scripted() {
  const requests: Request[] = [];
  const agent: Agent = async (request) => {
    requests.push(request);
    const properties = request.schema.properties as object;
    const harmless = request.prompt.includes("// Sums prices.");
    const ids = [...new Set([...request.prompt.matchAll(/"id": "(C\d+)"/g)].map((match) => match[1]!))];
    let output: JsonObject;
    if ("claims" in properties) {
      output = { claims: harmless ? [NAMING] : [QUANTITY, FLOATS, NAMING] };
    } else if ("verdicts" in properties) {
      const blocked = (id: string) => request.model === "fake/lax" || (id === "C1" && !harmless);
      output = { verdicts: ids.map((id) => ({ claim: id, verdict: blocked(id) ? "block" : "reject", duplicate_of: "", reason: "checked" })) };
    } else {
      output = { matches: ids.map((id) => ({ claim: id, issue: { C1: "quantity", C2: "floats" }[id] ?? "" })) };
    }
    return { output, usage: { input: 100, output: 10, cost: 0.25, cache: { read: 1000, write: 0 } }, raw: "" };
  };
  return { agent, requests };
}

async function runEval(context: TestContext, agent: Agent, flags: string[] = ["--config", "careful.json", "lax.json"]) {
  const log = context.mock.method(console, "log", () => {});
  const error = context.mock.method(console, "error", () => {});
  await writeFile(join(directory, "cases.json"), JSON.stringify(benchmark));
  const previous = process.cwd();
  process.chdir(directory);
  try {
    const status = await main(["eval", "--cases", "cases.json", "--grader", "fake/matcher", ...flags], agent);
    const printed = (mock: typeof log) => mock.mock.calls.map((call) => call.arguments[0]).join("\n");
    const saved = await readFile(join(directory, "results", "eval.md"), "utf8").catch(() => "");
    return { status, output: printed(log), errors: printed(error), saved, rows: rows(printed(log)) };
  } finally {
    process.chdir(previous);
  }
}

/** The printed table as measure to values. */
function rows(output: string): Record<string, string[]> {
  const cells = output.split("\n").filter((line) => line.startsWith("| ")).map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()));
  return Object.fromEntries(cells.map(([measure, ...values]) => [measure, values]));
}

test("the scorecard compares configs on issues found, wrong findings, clean cases and cost", async (context) => {
  const { status, rows, errors, saved } = await runEval(context, scripted().agent);

  assert.equal(status, 0);
  assert.deepEqual(rows, {
    "Measure": ["careful", "lax"],
    "Reviews completed": ["2 of 2", "2 of 2"],
    "Blocking issues claimed by an investigator": ["1 of 1", "1 of 1"],
    "Blocking issues found": ["1 of 1", "1 of 1"],
    "Blocking issues marked blocking": ["1 of 1", "1 of 1"],
    "Advice issues found": ["0 of 0", "0 of 0"],
    "Advice issues marked blocking": ["0 of 0", "0 of 0"],
    "Findings reported": ["1, 1 of them blocking", "4, 4 of them blocking"],
    "Wrong findings": ["0, 0 of them blocking", "1, 1 of them blocking"],
    "Findings nobody has checked": ["0, 0 of them blocking", "2, 2 of them blocking"],
    "Clean reviews with a blocking finding": ["0 of 1", "1 of 1"],
    "Tokens in, cached and out": ["400, 4000 and 40", "400, 4000 and 40"],
    "Cost": ["$1.00", "$1.00"],
  });
  assert.equal(errors, [
    "careful broken: 1 finding, 1 of 1 known issues found",
    "careful harmless: 0 findings, 0 of 0 known issues found",
    "lax broken: 3 findings, 1 of 1 known issues found",
    "lax harmless: 1 finding, 0 of 0 known issues found",
  ].join("\n"));
  assert.match(saved, /## careful\n\nNothing to look at\./);
  assert.match(saved, /## lax\n\n- broken C2, Prices are summed as floats: matches an issue that was declined or shown to be false\n- broken C3, The name sum is vague: matches no known issue/);
  assert.equal(JSON.parse(await readFile(join(directory, "results", "eval.json"), "utf8"))[1].outcomes[0].matches.C2, "floats");
});

test("the matcher sees the known issues and the claims without statuses or verdicts", async (context) => {
  const { agent, requests } = scripted();

  await runEval(context, agent, ["--config", "careful.json"]);

  const matching = requests.filter((request) => "matches" in (request.schema.properties as object));
  assert.equal(matching.length, 1, "the case without known issues needs no matcher");
  assert.equal(matching[0]!.model, "fake/matcher");
  assert.match(matching[0]!.prompt, /orders are undercharged/);
  assert.match(matching[0]!.prompt, /Totals ignore quantity/);
  assert.doesNotMatch(matching[0]!.prompt, /"verdict"|"status"|"severity"/);
});

test("an issue the verifier rejects or downgrades shows in its own row", async (context) => {
  const { agent } = scripted();
  const verdicts = (verdict: string): Agent => async (request) => {
    const result = await agent(request);
    const changed = (result.output.verdicts as object[] | undefined)?.map((entry) => ({ ...entry, verdict }));
    return changed ? { ...result, output: { verdicts: changed } } : result;
  };

  const rejected = await runEval(context, verdicts("reject"), ["--config", "careful.json", "--out", "rejected"]);
  const advised = await runEval(context, verdicts("advise"), ["--config", "careful.json", "--out", "advised"]);

  assert.deepEqual(rejected.rows["Blocking issues claimed by an investigator"], ["1 of 1"]);
  assert.deepEqual(rejected.rows["Blocking issues found"], ["0 of 1"]);
  assert.match(await readFile(join(directory, "rejected", "eval.md"), "utf8"), /- broken: quantity was claimed and not reported/);
  assert.deepEqual(advised.rows["Blocking issues found"], ["1 of 1"]);
  assert.deepEqual(advised.rows["Blocking issues marked blocking"], ["0 of 1"]);
});

test("a case that fails counts against the config and the rest still run", async (context) => {
  benchmark.cases[0]!.head = "0".repeat(40);
  const { agent } = scripted();
  const failing: Agent = async (request) => {
    if (request.prompt.includes("// Sums prices.")) throw new OpencodeError("provider.auth: Invalid API key");
    return agent(request);
  };

  const { status, rows, errors } = await runEval(context, failing, ["--config", "careful.json"]);

  assert.equal(status, 1);
  assert.deepEqual(rows["Reviews completed"], ["0 of 2"]);
  assert.match(errors, /careful broken: failed, git fetch failed/);
  assert.match(errors, /careful harmless: failed, provider.auth: Invalid API key/);
  const [cache] = await readdir(join(directory, "results", "repositories"));
  assert.equal((await git(join(directory, "results", "repositories", cache!), "worktree", "list")).trim().split("\n").length, 1);
});

test("a second eval replays the saved steps without calling a model", async (context) => {
  const first = await runEval(context, scripted().agent);

  const second = await runEval(context, async () => {
    throw new Error("a model was called");
  });

  assert.equal(second.output, first.output);
});

test("each repeat of a case asks the models again", async (context) => {
  const { agent, requests } = scripted();

  const { rows } = await runEval(context, agent, ["--config", "careful.json", "--quick", "--runs", "2"]);

  assert.deepEqual(rows["Reviews completed"], ["2 of 2"]);
  assert.deepEqual(rows["Blocking issues found"], ["2 of 2"]);
  assert.equal(requests.filter((request) => "claims" in (request.schema.properties as object)).length, 2);
});

test("the group and quick options select cases", async (context) => {
  const held = await runEval(context, scripted().agent, ["--config", "careful.json", "--group", "held_back"]);
  const none = await runEval(context, scripted().agent, ["--config", "careful.json", "--group", "held_back", "--quick"]);

  assert.deepEqual(held.rows["Clean reviews with a blocking finding"], ["0 of 1"]);
  assert.deepEqual(held.rows["Reviews completed"], ["1 of 1"]);
  assert.equal(none.status, 1);
  assert.match(none.errors, /no case matches the selection/);
});

test("the eval command explains a case without a commit", async (context) => {
  benchmark.cases[0]!.head = "";

  const { status, errors } = await runEval(context, scripted().agent);

  assert.equal(status, 1);
  assert.match(errors, /case broken lacks a repo, a commit/);
});
