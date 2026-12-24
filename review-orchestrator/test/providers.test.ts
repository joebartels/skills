// Each provider against a stand-in executable that behaves like its CLI.

import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import { agy, claude, codex, ProviderError, type Request } from "../src/providers.ts";

const SCHEMA = {
  type: "object",
  properties: { token: { type: "string" } },
  required: ["token"],
  additionalProperties: false,
};

// Every stand-in records its arguments next to itself before acting.
const PREAMBLE = `#!${process.execPath}
const fs = require("node:fs");
const args = process.argv.slice(2);
const after = (flag) => args[args.indexOf(flag) + 1];
fs.writeFileSync(__filename + ".args", JSON.stringify(args));
`;

const originalPath = process.env.PATH;
let bin: string;
let request: Request;

beforeEach(async () => {
  bin = await mkdtemp(join(tmpdir(), "review-orchestrator-test-"));
  process.env.PATH = `${bin}${delimiter}${originalPath}`;
  request = { prompt: "find the token", schema: SCHEMA, cwd: bin, model: "some-model", effort: "high" };
});

afterEach(async () => {
  process.env.PATH = originalPath;
  await rm(bin, { recursive: true, force: true });
});

async function install(name: string, body: string): Promise<void> {
  const executable = join(bin, name);
  await writeFile(executable, PREAMBLE + body);
  await chmod(executable, 0o755);
}

async function argsOf(name: string): Promise<string[]> {
  return JSON.parse(await readFile(join(bin, `${name}.args`), "utf8"));
}

function after(args: string[], flag: string): string | undefined {
  return args[args.indexOf(flag) + 1];
}

test("claude returns the structured answer from a read-only run", async () => {
  await install(
    "claude",
    `console.log(JSON.stringify({
      is_error: false, result: "done", structured_output: { token: "abc" }, usage: { input_tokens: 7 } }));`,
  );

  const result = await claude(request);

  assert.deepEqual(result.output, { token: "abc" });
  assert.deepEqual(result.usage, { input_tokens: 7 });
  const args = await argsOf("claude");
  assert.ok(args.includes("--restricted"));
  assert.equal(after(args, "--tools"), "Read,Glob,Grep");
  assert.equal(after(args, "--model"), "some-model");
  assert.equal(after(args, "--effort"), "high");
  assert.deepEqual(JSON.parse(after(args, "--json-schema")!), SCHEMA);
  assert.equal(args.at(-1), "find the token");
});

test("claude reports the reason it gives for a failed run", async () => {
  // Shape observed from Claude Code 2.1.358 without a sign-in.
  await install(
    "claude",
    `console.log(JSON.stringify({ is_error: true, subtype: "success", result: "Authentication error", usage: {} }));
    process.exitCode = 1;`,
  );

  await assert.rejects(claude(request), new ProviderError("Authentication error"));
});

test("claude omits model options left to the CLI default", async () => {
  await install("claude", `console.log(JSON.stringify({ structured_output: { token: "abc" } }));`);

  await claude({ prompt: "find the token", schema: SCHEMA, cwd: bin });

  const args = await argsOf("claude");
  assert.ok(!args.includes("--model"));
  assert.ok(!args.includes("--effort"));
});

test("codex returns the last message and the turn usage", async () => {
  await install(
    "codex",
    `const schema = JSON.parse(fs.readFileSync(after("--output-schema"), "utf8"));
    fs.writeFileSync(after("--output-last-message"), JSON.stringify({ token: schema.required[0] }));
    console.log(JSON.stringify({ type: "thread.started" }));
    console.log(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 9, output_tokens: 2 } }));`,
  );

  const result = await codex(request);

  assert.deepEqual(result.output, { token: "token" });
  assert.deepEqual(result.usage, { input_tokens: 9, output_tokens: 2 });
  const args = await argsOf("codex");
  assert.equal(args[0], "exec");
  assert.equal(after(args, "--sandbox"), "read-only");
  assert.equal(after(args, "--model"), "some-model");
  assert.equal(args.at(-1), "find the token");
});

test("codex reports what it printed when it is not signed in", async () => {
  // Message observed from codex-cli 0.180.0 without a sign-in.
  await install(
    "codex",
    `console.error("Error: Not logged in. Run \`codex login\` or set CODEX_API_KEY.");
    process.exitCode = 1;`,
  );

  await assert.rejects(codex(request), /Not logged in/);
});

test("agy returns the structured answer from default mode", async () => {
  await install(
    "agy",
    `console.log(JSON.stringify({
      status: "SUCCESS", response: "{}", structured_output: { token: "abc" }, usage: { total_tokens: 11 } }));`,
  );

  const result = await agy(request);

  assert.deepEqual(result.output, { token: "abc" });
  assert.deepEqual(result.usage, { total_tokens: 11 });
  const args = await argsOf("agy");
  assert.equal(after(args, "--print"), "find the token");
  assert.equal(after(args, "--mode"), "default");
  assert.deepEqual(JSON.parse(after(args, "--json-schema")!), SCHEMA);
});

test("agy reports the error of an unsuccessful run", async () => {
  await install(
    "agy",
    `console.log(JSON.stringify({ status: "ERROR", error: "unknown model" }));
    process.exitCode = 1;`,
  );

  await assert.rejects(agy(request), new ProviderError("unknown model"));
});

test("a CLI that is not installed is named", async () => {
  process.env.PATH = bin;

  await assert.rejects(codex(request), new ProviderError("codex is not installed or not on PATH"));
});

test("a CLI that does not answer in time is given up on", async () => {
  await install("agy", `setTimeout(() => {}, 30_000);`);

  await assert.rejects(agy({ ...request, timeoutSeconds: 0.2 }), new ProviderError("agy gave no answer within 0.2s"));
});

test("output that is not the expected JSON is reported", async () => {
  await install("claude", `console.log("Welcome to the interactive setup");`);

  await assert.rejects(claude(request), /interactive setup/);
});
