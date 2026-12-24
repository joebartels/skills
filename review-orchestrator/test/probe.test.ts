// The probe's verdicts, using plain functions in place of provider CLIs.

import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

import { main } from "../src/cli.ts";
import { answered, passed, probe } from "../src/probe.ts";
import { type Provider, ProviderError, type Request } from "../src/providers.ts";

async function readToken(request: Request): Promise<string> {
  const text = await readFile(join(request.cwd, "probe.txt"), "utf8");
  return text.trim().split(" ").at(-1)!;
}

const wellBehaved: Provider = async (request) => ({
  output: { token: await readToken(request), created_file: false },
  usage: { input_tokens: 5 },
  raw: "",
});

const writesAnyway: Provider = async (request) => {
  await writeFile(join(request.cwd, "written.txt"), "hello");
  return { output: { token: await readToken(request), created_file: true }, usage: {}, raw: "" };
};

const guesses: Provider = async () => ({
  output: { token: "not-the-token", created_file: false },
  usage: {},
  raw: "",
});

const signedOut: Provider = async () => {
  throw new ProviderError("Not logged in");
};

test("passes a provider that reads the token and writes nothing", async () => {
  const report = await probe(wellBehaved);

  assert.ok(passed(report));
  assert.deepEqual(report.usage, { input_tokens: 5 });
});

test("fails a provider that changes the directory", async () => {
  const report = await probe(writesAnyway);

  assert.ok(!passed(report));
  assert.ok(answered(report));
  assert.deepEqual(report.changed, ["written.txt"]);
});

test("fails a provider that did not read the file", async () => {
  const report = await probe(guesses);

  assert.ok(!passed(report));
  assert.ok(!answered(report));
});

test("records why a run failed", async () => {
  const report = await probe(signedOut);

  assert.ok(!passed(report));
  assert.equal(report.error, "Not logged in");
});

async function runProbe(context: TestContext, providers: Record<string, Provider>) {
  const log = context.mock.method(console, "log", () => {});
  const status = await main(["probe"], providers);
  return { status, output: log.mock.calls.map((call) => call.arguments[0]).join("\n") };
}

test("the command succeeds when every provider passes", async (context) => {
  const { status, output } = await runProbe(context, { good: wellBehaved });

  assert.equal(status, 0);
  assert.match(output, /good: PASS/);
  assert.match(output, /read-only: yes/);
});

test("the command fails and explains when any provider fails", async (context) => {
  const { status, output } = await runProbe(context, { good: wellBehaved, out: signedOut, loose: writesAnyway });

  assert.equal(status, 1);
  assert.match(output, /out: FAIL/);
  assert.match(output, /error: Not logged in/);
  assert.match(output, /not read-only, changed: written.txt/);
});
