// The probe's verdicts, using plain functions in place of OpenCode.

import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

import { main } from "../src/cli.ts";
import { type Agent, OpencodeError, type Request } from "../src/opencode.ts";
import { answered, passed, probe } from "../src/probe.ts";

async function readToken(request: Request): Promise<string> {
  const text = await readFile(join(request.cwd, "probe.txt"), "utf8");
  return text.trim().split(" ").at(-1)!;
}

const wellBehaved: Agent = async (request) => ({
  output: { token: await readToken(request), created_file: false },
  usage: { input_tokens: 5 },
  raw: "",
});

const writesAnyway: Agent = async (request) => {
  await writeFile(join(request.cwd, "written.txt"), "hello");
  return { output: { token: await readToken(request), created_file: true }, usage: {}, raw: "" };
};

const guesses: Agent = async () => ({
  output: { token: "not-the-token", created_file: false },
  usage: {},
  raw: "",
});

const signedOut: Agent = async () => {
  throw new OpencodeError("Not logged in");
};

test("passes a model that reads the token and writes nothing", async () => {
  const report = await probe(wellBehaved);

  assert.ok(passed(report));
  assert.deepEqual(report.usage, { input_tokens: 5 });
});

test("fails a model that changes the directory", async () => {
  const report = await probe(writesAnyway);

  assert.ok(!passed(report));
  assert.ok(answered(report));
  assert.deepEqual(report.changed, ["written.txt"]);
});

test("fails a model that did not read the file", async () => {
  const report = await probe(guesses);

  assert.ok(!passed(report));
  assert.ok(!answered(report));
});

test("records why a run failed", async () => {
  const report = await probe(signedOut);

  assert.ok(!passed(report));
  assert.equal(report.error, "Not logged in");
});

async function runProbe(context: TestContext, agent: Agent, models: string[]) {
  const log = context.mock.method(console, "log", () => {});
  const status = await main(["probe", ...models], agent);
  return { status, output: log.mock.calls.map((call) => call.arguments[0]).join("\n") };
}

test("the command succeeds when every model passes", async (context) => {
  const { status, output } = await runProbe(context, wellBehaved, ["openai/a", "google/b"]);

  assert.equal(status, 0);
  assert.match(output, /openai\/a: PASS/);
  assert.match(output, /google\/b: PASS/);
  assert.match(output, /read-only: yes/);
});

test("the command probes OpenCode's default model when none is named", async (context) => {
  const { status, output } = await runProbe(context, wellBehaved, []);

  assert.equal(status, 0);
  assert.match(output, /default model: PASS/);
});

test("the command fails and explains when a model fails", async (context) => {
  const byModel: Agent = (request) => (request.model === "openai/out" ? signedOut(request) : writesAnyway(request));
  const { status, output } = await runProbe(context, byModel, ["openai/out", "openai/loose"]);

  assert.equal(status, 1);
  assert.match(output, /openai\/out: FAIL/);
  assert.match(output, /error: Not logged in/);
  assert.match(output, /not read-only, changed: written.txt/);
});
