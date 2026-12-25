// Scoring configurations against labelled cases, with a scripted function in place of the models.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test, type TestContext } from "node:test";

import { main } from "../src/cli.ts";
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

const LABELS = [
  { id: "quantity", defect: true, summary: "total.js no longer multiplies by quantity, so orders are undercharged." },
  { id: "floats", defect: false, summary: "Prices are integer cents, so summing them as numbers is exact." },
];

let directory: string;
let cases: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "review-orchestrator-test-"));
  const repository = join(directory, "shop");
  cases = join(directory, "cases");
  await mkdir(repository);
  await mkdir(cases);
  const commit = async (content: string) => {
    await writeFile(join(repository, "total.js"), content);
    await git(repository, "add", ".");
    await git(repository, "-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", "commit", "-qm", "change");
    return (await git(repository, "rev-parse", "HEAD")).trim();
  };
  await git(repository, "init", "-q", "-b", "main");
  const base = await commit("export const total = (items) => {\n  let sum = 0;\n  for (const item of items) sum += item.price * item.quantity;\n  return sum;\n};\n");
  const broken = await commit("export const total = (items) => {\n  let sum = 0;\n  for (const item of items) sum += item.price;\n  return sum;\n};\n");
  const harmless = await commit("export const total = (items) => {\n  let sum = 0;\n  for (const item of items) sum += item.price;\n  return sum;\n};\n// Sums prices.\n");
  await writeCase("broken", { repository: "../shop", base, head: broken, labels: LABELS });
  await writeCase("harmless", { repository: "../shop", base: broken, head: harmless, labels: [] });
  await writeFile(join(directory, "careful.json"), JSON.stringify({ investigators: ["fake/finder"], verifier: "fake/careful" }));
  await writeFile(join(directory, "lax.json"), JSON.stringify({ investigators: ["fake/finder"], verifier: "fake/lax" }));
});

afterEach(() => rm(directory, { recursive: true, force: true }));

const writeCase = (name: string, content: object) => writeFile(join(cases, `${name}.json`), JSON.stringify(content));

/**
 * Plays every role. The investigator claims the defect, a non-defect and a nit in the broken
 * case, in that order, and a nit in the harmless one. The careful verifier reports only the
 * defect, and the lax one reports everything. The grader knows which claim is which.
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
      const reported = (id: string) => request.model === "fake/lax" || (id === "C1" && !harmless);
      output = { verdicts: ids.map((id) => ({ claim: id, verdict: reported(id) ? "block" : "reject", duplicate_of: "", reason: "checked" })) };
    } else {
      output = { matches: ids.map((id) => ({ claim: id, label: { C1: "quantity", C2: "floats" }[id] ?? "" })) };
    }
    return { output, usage: { input: 100, output: 10, cost: 0.25 }, raw: "" };
  };
  return { agent, requests };
}

async function runEval(context: TestContext, agent: Agent, configs = ["careful.json", "lax.json"]) {
  const log = context.mock.method(console, "log", () => {});
  const error = context.mock.method(console, "error", () => {});
  const files = configs.map((config) => join(directory, config));
  const status = await main(["eval", "--cases", cases, "--grader", "fake/grader", "--config", ...files], agent);
  const printed = (mock: typeof log) => mock.mock.calls.map((call) => call.arguments[0]).join("\n");
  return { status, output: printed(log), errors: printed(error) };
}

test("the scorecard compares configs on defects, noise, clean cases and cost", async (context) => {
  const { status, output } = await runEval(context, scripted().agent);

  assert.equal(status, 0);
  const rows = Object.fromEntries(output.split("\n").filter((line) => line.startsWith("| ")).map((line) => {
    const [measure, ...values] = line.split("|").slice(1, -1).map((cell) => cell.trim());
    return [measure, values];
  }));
  assert.deepEqual(rows, {
    "Measure": ["careful", "lax"],
    "Reviews completed": ["2 of 2", "2 of 2"],
    "Defects claimed by an investigator": ["1 of 1", "1 of 1"],
    "Defects reported": ["1 of 1", "1 of 1"],
    "Findings reported": ["1", "4"],
    "Findings that match a non-defect": ["0", "1"],
    "Findings that match no label": ["0", "2"],
    "Cases without a defect left clean": ["1 of 1", "0 of 1"],
    "Tokens in and out": ["400 and 40", "400 and 40"],
    "Cost": ["$1.00", "$1.00"],
  });
  assert.doesNotMatch(output, /## careful/);
  assert.match(output, /## lax\n\n- broken C2, Prices are summed as floats: matches floats, which is not a defect\n- broken C3, The name sum is vague: matches no label/);
  assert.equal(await readFile(join(cases, "results", "eval.md"), "utf8"), output);
  assert.equal(JSON.parse(await readFile(join(cases, "results", "eval.json"), "utf8"))[1].outcomes[0].matches.C2, "floats");
});

test("the grader sees the labels and the claims without their verdicts", async (context) => {
  const { agent, requests } = scripted();

  await runEval(context, agent, ["careful.json"]);

  const grading = requests.filter((request) => "matches" in (request.schema.properties as object));
  assert.equal(grading.length, 1, "the case without labels needs no grader");
  assert.equal(grading[0]!.model, "fake/grader");
  assert.match(grading[0]!.prompt, /orders are undercharged/);
  assert.match(grading[0]!.prompt, /Totals ignore quantity/);
  assert.doesNotMatch(grading[0]!.prompt, /"verdict"|"defect"/);
});

test("a defect the verifier rejects counts as claimed and not reported", async (context) => {
  const { agent } = scripted();
  const rejecting: Agent = async (request) => {
    const result = await agent(request);
    const verdicts = (result.output.verdicts as { verdict: string }[] | undefined)?.map((verdict) => ({ ...verdict, verdict: "reject" }));
    return verdicts ? { ...result, output: { verdicts } } : result;
  };

  const { output } = await runEval(context, rejecting, ["careful.json"]);

  assert.match(output, /\| Defects claimed by an investigator \| 1 of 1 \|/);
  assert.match(output, /\| Defects reported \| 0 of 1 \|/);
  assert.match(output, /- broken: quantity was claimed and not reported/);
});

test("a case whose model fails counts against the config and the rest still run", async (context) => {
  const { agent } = scripted();
  const failing: Agent = async (request) => {
    if (request.prompt.includes("// Sums prices.")) throw new OpencodeError("provider.auth: Invalid API key");
    return agent(request);
  };

  const { status, output } = await runEval(context, failing, ["careful.json"]);

  assert.equal(status, 1);
  assert.match(output, /\| Reviews completed \| 1 of 2 \|/);
  assert.match(output, /\| Cases without a defect left clean \| 0 of 1 \|/);
  assert.match(output, /- harmless: failed, provider.auth: Invalid API key/);
  assert.equal((await git(join(directory, "shop"), "worktree", "list")).trim().split("\n").length, 1);
});

test("a second run replays the saved steps without calling a model", async (context) => {
  const first = await runEval(context, scripted().agent);

  const second = await runEval(context, async () => {
    throw new Error("a model was called");
  });

  assert.equal(second.output, first.output);
});

test("a case can name its repository by URL, which is cloned once", async (context) => {
  await writeCase("harmless", { ...JSON.parse(await readFile(join(cases, "harmless.json"), "utf8")), repository: `file://${join(directory, "shop")}` });

  const { status, output } = await runEval(context, scripted().agent, ["careful.json"]);

  assert.equal(status, 0);
  assert.match(output, /\| Reviews completed \| 2 of 2 \|/);
  assert.equal((await readdir(join(cases, "results", "repositories"))).length, 1);
});

test("the eval command explains a case file without labels", async (context) => {
  await writeCase("broken", { repository: "../shop", base: "HEAD~1", head: "HEAD" });

  const { status, errors } = await runEval(context, scripted().agent);

  assert.equal(status, 1);
  assert.match(errors, /broken\.json: "labels" must be a list/);
});
