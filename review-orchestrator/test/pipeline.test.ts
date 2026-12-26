// A whole review of a small git repository, with a scripted function in place of the models.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test, type TestContext } from "node:test";

import { main } from "../src/cli.ts";
import { review } from "../src/graph.ts";
import { render } from "../src/report.ts";
import { type Agent, OpencodeError, type Request } from "../src/opencode.ts";
import { stored } from "../src/store.ts";
import { freeze, git, release } from "../src/target.ts";

const CONFIG = { investigators: ["fake/finder#high"], verifier: "fake/judge", report: ["block" as const, "advise" as const], prepare: [] };

const REAL = {
  title: "Totals ignore quantity",
  evidence: [{ file: "total.js", line: 1, quote: "sum += item.price;" }],
  trigger: "an item with quantity 2",
  consequence: "the customer is undercharged",
  contrary_evidence: "none",
  uncertainty: "none",
};
const INVENTED = { ...REAL, title: "Totals are rounded", evidence: [{ file: "total.js", line: 1, quote: "Math.round(sum)" }] };

let repository: string;
let previousDirectory: string;

beforeEach(async () => {
  repository = await mkdtemp(join(tmpdir(), "review-orchestrator-test-"));
  const commit = async (content: string) => {
    await writeFile(join(repository, "total.js"), content);
    await git(repository, "add", ".");
    await git(repository, "-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", "commit", "-qm", "change");
  };
  await git(repository, "init", "-q", "-b", "main");
  await commit("export const total = (items) => {\n  let sum = 0;\n  for (const item of items) sum += item.price * item.quantity;\n  return sum;\n};\n");
  await commit("export const total = (items) => {\n  let sum = 0;\n  for (const item of items) sum += item.price;\n  return sum;\n};\n");
  previousDirectory = process.cwd();
  process.chdir(repository);
});

afterEach(async () => {
  process.chdir(previousDirectory);
  await rm(repository, { recursive: true, force: true });
});

/** Answers investigators with claims and the verifier with verdicts, and records what it was asked. */
function scripted(claims: object[], verdicts: object[]) {
  const requests: Request[] = [];
  const agent: Agent = async (request) => {
    requests.push(request);
    const output = "claims" in (request.schema.properties as object) ? { claims } : { verdicts };
    return { output, usage: {}, raw: "" };
  };
  return { agent, requests };
}

const block = [{ claim: "C1", verdict: "block", duplicate_of: "", reason: "The loop dropped the quantity." }];

test("freeze pins the change and checks out its head apart from the working copy", async () => {
  await writeFile(join(repository, "total.js"), "uncommitted edit\n");

  const target = await freeze(repository, "HEAD~1", "HEAD");

  assert.equal(target.head, (await git(repository, "rev-parse", "HEAD")).trim());
  assert.equal(target.base, (await git(repository, "rev-parse", "HEAD~1")).trim());
  assert.deepEqual(target.files, ["total.js"]);
  assert.match(target.diff, /\+  for \(const item of items\) sum \+= item\.price;/);
  assert.match(await readFile(join(target.worktree, "total.js"), "utf8"), /sum \+= item\.price;/);

  await release(repository, target);
  assert.equal(existsSync(target.worktree), false);
});

test("reviewers get the author's words, and generated files and lockfiles by name only", async () => {
  await writeFile(join(repository, ".gitattributes"), "api.gen.js linguist-generated\n");
  await writeFile(join(repository, "api.gen.js"), "export const generated = 1;\n");
  await writeFile(join(repository, "package-lock.json"), '{ "lockfileVersion": 3 }\n');
  await writeFile(join(repository, "total.js"), "export const total = () => 0;\n");
  await git(repository, "add", ".");
  await git(repository, "-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", "commit", "-qm", "Stop counting");
  const { agent, requests } = scripted([], []);

  const target = await freeze(repository, "HEAD~1", "HEAD");
  await review(target, CONFIG, agent);
  await release(repository, target);

  assert.equal(target.intent, "Stop counting");
  assert.deepEqual(target.leftOut, ["api.gen.js", "package-lock.json"]);
  assert.match(target.diff, /total\.js/);
  assert.doesNotMatch(target.diff, /generated = 1|lockfileVersion/);
  assert.match(requests[0]!.prompt, /> Stop counting[^]*leaves out[^]*- api\.gen\.js\n- package-lock\.json/);
});

test("the review command runs the config's commands in the checkout and tells the models", async (context) => {
  const { agent, requests } = scripted([REAL], block);
  const fetched: boolean[] = [];
  const watching: Agent = (request) => {
    fetched.push(existsSync(join(request.cwd, "deps.txt")));
    return agent(request);
  };

  const { status } = await runReview(context, watching, { ...CONFIG, prepare: ["echo fetched > deps.txt"] });

  assert.equal(status, 0);
  assert.deepEqual(fetched, [true, true]);
  assert.equal(existsSync(join(repository, "deps.txt")), false);
  for (const request of requests) assert.match(request.prompt, /These commands were run in the checkout[^]*\n- echo fetched > deps\.txt/);
});

test("the review command fails and removes its checkout when a command of the config fails", async (context) => {
  const { agent, requests } = scripted([REAL], block);

  const { status, errors } = await runReview(context, agent, { ...CONFIG, prepare: ["echo no network >&2; exit 3"] });

  assert.equal(status, 1);
  assert.match(errors, /prepare command failed: echo no network >&2; exit 3: no network/);
  assert.equal(requests.length, 0);
  assert.deepEqual((await git(repository, "worktree", "list", "--porcelain")).match(/^worktree /gm)?.length, 1);
});

test("a review sends the verifier only the claims whose evidence exists", async () => {
  const { agent, requests } = scripted([REAL, INVENTED], block);
  const target = await freeze(repository, "HEAD~1", "HEAD");

  const result = await review(target, CONFIG, agent);
  await release(repository, target);

  assert.equal(result.complete, true);
  assert.deepEqual(result.claims.map((claim) => [claim.id, claim.verdict, claim.evidence[0]!.line]), [["C1", "block", 3]]);
  assert.deepEqual(result.dropped.map((claim) => claim.title), ["Totals are rounded"]);
  assert.deepEqual(requests.map((request) => request.model), ["fake/finder#high", "fake/judge"]);
  assert.equal(requests[0]!.cwd, target.worktree);
  assert.match(requests[0]!.prompt, /Head commit: [0-9a-f]{40}[^]*\+  for \(const item of items\) sum \+= item\.price;/);
  assert.match(requests[1]!.prompt, /"id": "C1"/);
  assert.doesNotMatch(requests[1]!.prompt, /Totals are rounded/);
});

test("a review keeps what one investigator found when another fails, and is incomplete", async () => {
  const { agent } = scripted([REAL], block);
  const flaky: Agent = async (request) => {
    if (request.model === "fake/broken") throw new OpencodeError("provider.rate-limit: slow down");
    return agent(request);
  };
  const target = await freeze(repository, "HEAD~1", "HEAD");

  const result = await review(target, { ...CONFIG, investigators: ["fake/finder#high", "fake/broken"] }, flaky);
  await release(repository, target);

  assert.deepEqual(result.claims.map((claim) => claim.verdict), ["block"]);
  assert.deepEqual(result.failures, ["investigate fake/broken: provider.rate-limit: slow down"]);
  assert.equal(result.complete, false);
  assert.match(render(result, CONFIG.report), /Incomplete: 1 finding[^]*Part of this review is missing, because a model failed:\n\n- investigate fake\/broken/);
});

test("a review with no surviving claim does not call the verifier", async () => {
  const { agent, requests } = scripted([INVENTED], []);
  const target = await freeze(repository, "HEAD~1", "HEAD");

  const result = await review(target, CONFIG, agent);
  await release(repository, target);

  assert.equal(result.complete, true);
  assert.deepEqual(result.claims, []);
  assert.equal(requests.length, 1);
});

test("a second run replays the saved steps without calling a model", async () => {
  const steps = join(repository, ".git", "steps");
  const noModel: Agent = async () => {
    throw new Error("a model was called");
  };
  const run = async (agent: Agent) => {
    const target = await freeze(repository, "HEAD~1", "HEAD");
    try {
      return await review(target, CONFIG, stored(agent, steps, target.head));
    } finally {
      await release(repository, target);
    }
  };

  const first = await run(scripted([REAL], block).agent);
  const second = await run(noModel);

  assert.deepEqual(second, first);
});

async function runReview(context: TestContext, agent: Agent, config: object = CONFIG) {
  const log = context.mock.method(console, "log", () => {});
  const error = context.mock.method(console, "error", () => {});
  await writeFile(join(repository, ".git", "config.json"), JSON.stringify(config));
  const status = await main(["review", "--config", ".git/config.json", "--base", "HEAD~1"], agent);
  const printed = (mock: typeof log) => mock.mock.calls.map((call) => call.arguments[0]).join("\n");
  return { status, output: printed(log), errors: printed(error) };
}

test("the review command prints the report and saves it in the git directory", async (context) => {
  const { status, output } = await runReview(context, scripted([REAL], block).agent);

  assert.equal(status, 0);
  assert.match(output, /Complete: 1 finding from 1 claims/);
  assert.match(output, /## C1 · block · Totals ignore quantity/);
  const out = join(repository, ".git", "review-orchestrator");
  assert.equal(await readFile(join(out, "review.md"), "utf8"), output);
  assert.equal(JSON.parse(await readFile(join(out, "review.json"), "utf8")).claims[0].verdict, "block");
  assert.equal((await git(repository, "worktree", "list")).trim().split("\n").length, 1);
});

test("the review command reports each stage as it finishes, apart from the report", async (context) => {
  const { errors } = await runReview(context, scripted([REAL, INVENTED], block).agent);

  assert.match(errors, new RegExp([
    "^reviewing [0-9a-f]{12}\\.\\.[0-9a-f]{12}: 1 file changed",
    "investigate fake/finder#high: 2 claims, \\d+s",
    "pool: 1 kept, 1 dropped for evidence that was not found",
    "verify fake/judge: 1 block, \\d+s$",
  ].join("\n")));
});

test("the review command refuses a change with nothing in it", async (context) => {
  const { agent, requests } = scripted([REAL], block);
  await writeFile(join(repository, ".git", "config.json"), JSON.stringify(CONFIG));
  const error = context.mock.method(console, "error", () => {});

  const status = await main(["review", "--config", ".git/config.json", "--base", "main"], agent);

  assert.equal(status, 1);
  assert.match(error.mock.calls[0]!.arguments[0], /^error: nothing to review: HEAD \([0-9a-f]{12}\) has no changes since main/);
  assert.equal(requests.length, 0);
  assert.equal((await git(repository, "worktree", "list")).trim().split("\n").length, 1);
});

test("the review command fails when a claim is left without a verdict", async (context) => {
  const { status, output } = await runReview(context, scripted([REAL], []).agent);

  assert.equal(status, 1);
  assert.match(output, /Incomplete: 0 findings/);
});

test("the review command reports a model failure and removes its checkout", async (context) => {
  const failing: Agent = async () => {
    throw new OpencodeError("provider.auth: Invalid API key");
  };

  const { status, errors } = await runReview(context, failing);

  assert.equal(status, 1);
  assert.match(errors, /\nerror: provider.auth: Invalid API key$/);
  assert.equal((await git(repository, "worktree", "list")).trim().split("\n").length, 1);
});

test("reviewers rate their own claims and no verifier is called", async (context) => {
  const requests: Request[] = [];
  const agent: Agent = async (request) => {
    requests.push(request);
    const severity = request.model === "fake/strict" ? "blocking" : "advice";
    return { output: { claims: [{ title: REAL.title, evidence: REAL.evidence, trigger: REAL.trigger, consequence: REAL.consequence, severity }] }, usage: {}, raw: "" };
  };

  const { status, output, errors } = await runReview(context, agent, { reviewers: ["fake/mild", "fake/strict"] });

  assert.equal(status, 0);
  assert.deepEqual(requests.map((request) => request.model).sort(), ["fake/mild", "fake/strict"]);
  for (const request of requests) assert.match(request.prompt, /Rate each claim yourself/);
  assert.match(errors, /merge: 1 block, 1 duplicate/);
  assert.match(output, /Complete: 1 finding from 2 claims[^]*## C2 · block · Totals ignore quantity[^]*Rated blocking by fake\/strict\.[^]*Also reported as C1\./);
});

test("a validator drops findings without seeing who raised them or how they were rated", async (context) => {
  const requests: Request[] = [];
  const rated = (claim: typeof REAL, severity: string) => ({ title: claim.title, evidence: claim.evidence, trigger: claim.trigger, consequence: claim.consequence, severity });
  const nit = { ...REAL, title: "The sum starts at zero", evidence: [{ file: "total.js", line: 2, quote: "let sum = 0;" }] };
  const agent: Agent = async (request) => {
    requests.push(request);
    const output =
      request.model === "fake/reviewer"
        ? { claims: [rated(REAL, "blocking"), rated(nit, "blocking")] }
        : { verdicts: [{ claim: "C2", keep: false, reason: "Zero is the right start." }, { claim: "C9", keep: false, reason: "No such finding." }] };
    return { output, usage: {}, raw: "" };
  };

  const { status, output, errors } = await runReview(context, agent, { reviewers: ["fake/reviewer"], validator: "fake/validator" });

  assert.equal(status, 0);
  assert.deepEqual(requests.map((request) => request.model), ["fake/reviewer", "fake/validator"]);
  assert.match(requests[1]!.prompt, /"id": "C1"[^]*"id": "C2"/);
  assert.doesNotMatch(requests[1]!.prompt.split("## Findings")[1]!, /fake\/reviewer|severity|blocking/);
  assert.match(errors, /validate fake\/validator: 1 block, 1 reject/);
  assert.match(output, /Complete: 1 finding from 2 claims\. 1 rejected/);
  assert.match(output, /## C1 · block · Totals ignore quantity/);
  assert.doesNotMatch(output, /The sum starts at zero/);
});

test("the review command explains a validator without reviewers", async (context) => {
  const { status, errors } = await runReview(context, scripted([], []).agent, { investigators: ["fake/finder"], verifier: "fake/judge", validator: "fake/validator" });

  assert.equal(status, 1);
  assert.match(errors, /"validator" goes with "reviewers"/);
});

test("the review command explains a config that names both reviewers and a verifier", async (context) => {
  const { status, errors } = await runReview(context, scripted([], []).agent, { reviewers: ["fake/finder"], verifier: "fake/judge" });

  assert.equal(status, 1);
  assert.match(errors, /give either "reviewers", or "investigators" and "verifier"/);
});

test("the review command explains a config without a verifier", async (context) => {
  const { status, errors } = await runReview(context, scripted([], []).agent, { investigators: ["fake/finder"] });

  assert.equal(status, 1);
  assert.match(errors, /"verifier" must be a model id/);
});
