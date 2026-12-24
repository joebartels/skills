// Each provider against a stand-in executable that behaves like its agent.

import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import { claude, codex, gemini, opencode, ProviderError, type Request } from "../src/providers.ts";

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

test("gemini returns the JSON object it was asked for in the prompt", async () => {
  await install(
    "gemini",
    `console.log(JSON.stringify({
      response: "\`\`\`json\\n{\\"token\\": \\"abc\\"}\\n\`\`\`",
      stats: { models: { "some-model": { tokens: { total: 30 } } } } }));`,
  );

  const result = await gemini({ ...request, effort: undefined });

  assert.deepEqual(result.output, { token: "abc" });
  assert.deepEqual(result.usage, { "some-model": { tokens: { total: 30 } } });
  const args = await argsOf("gemini");
  assert.ok(args.includes("--skip-trust"));
  assert.equal(after(args, "--approval-mode"), "default");
  assert.equal(after(args, "--model"), "some-model");
  const prompt = after(args, "--prompt")!;
  assert.ok(prompt.startsWith("find the token"));
  assert.ok(prompt.endsWith(JSON.stringify(SCHEMA)));
});

test("gemini reports the error it prints for a failed run", async () => {
  // Shape observed from Gemini CLI 0.74.1 with no usable sign-in.
  await install(
    "gemini",
    `console.error(JSON.stringify({ error: { type: "Error", message: "Invalid auth method selected.", code: 41 } }));
    process.exitCode = 41;`,
  );

  await assert.rejects(gemini({ ...request, effort: undefined }), /Invalid auth method selected/);
});

test("gemini reports an answer that is not a JSON object", async () => {
  await install("gemini", `console.log(JSON.stringify({ response: "The token is abc." }));`);

  await assert.rejects(gemini({ ...request, effort: undefined }), /did not answer with a JSON object: The token is abc/);
});

test("gemini refuses an effort level it cannot apply", async () => {
  await assert.rejects(gemini(request), new ProviderError("gemini has no reasoning effort option"));
});

// Serves the two endpoints the provider calls, recording what it was started with and sent.
function opencodeServer(onPrompt: string): string {
  return `const http = require("node:http");
    const record = { config: JSON.parse(process.env.OPENCODE_CONFIG_CONTENT), prompt: null };
    const server = http.createServer((request, response) => {
      let body = "";
      request.on("data", (chunk) => (body += chunk));
      request.on("end", () => {
        response.setHeader("content-type", "application/json");
        if (!request.url.includes("/message")) return response.end(JSON.stringify({ id: "ses_1" }));
        record.prompt = JSON.parse(body);
        fs.writeFileSync(__filename + ".record", JSON.stringify(record));
        ${onPrompt}
      });
    });
    server.listen(0, "127.0.0.1", () =>
      console.log("opencode server listening on http://127.0.0.1:" + server.address().port));`;
}

test("opencode returns the structured answer from a session that can only read", async () => {
  await install(
    "opencode",
    opencodeServer(`response.end(JSON.stringify({ info: { structured: { token: "abc" }, tokens: { input: 3 } }, parts: [] }));`),
  );

  const result = await opencode({ ...request, model: "openrouter/vendor/some-model" });

  assert.deepEqual(result.output, { token: "abc" });
  assert.deepEqual(result.usage, { input: 3 });
  const record = JSON.parse(await readFile(join(bin, "opencode.record"), "utf8"));
  assert.deepEqual(record.prompt.model, { providerID: "openrouter", modelID: "vendor/some-model" });
  assert.equal(record.prompt.variant, "high");
  assert.deepEqual(record.prompt.format, { type: "json_schema", schema: SCHEMA });
  assert.deepEqual(record.prompt.parts, [{ type: "text", text: "find the token" }]);
  assert.equal(record.config.permission["*"], "deny");
  assert.equal(record.config.permission.edit, undefined);
  assert.equal(record.config.permission.bash, undefined);
});

test("opencode reports the error a session ends with", async () => {
  await install(
    "opencode",
    opencodeServer(`response.end(JSON.stringify({
      info: { error: { name: "ProviderAuthError", data: { message: "not connected" } }, tokens: {} }, parts: [] }));`),
  );

  await assert.rejects(opencode({ ...request, model: "openai/some-model" }), /ProviderAuthError.*not connected/);
});

test("opencode rejects a model id without a provider", async () => {
  await assert.rejects(opencode({ ...request, model: "some-model" }), /provider\/model/);
});

test("opencode gives up on a session that does not answer in time", async () => {
  await install("opencode", opencodeServer(""));

  await assert.rejects(
    opencode({ ...request, model: "openai/some-model", timeoutSeconds: 0.5 }),
    new ProviderError("opencode gave no answer within 0.5s"),
  );
});

test("a CLI that is not installed is named", async () => {
  process.env.PATH = bin;

  await assert.rejects(codex(request), new ProviderError("codex is not installed or not on PATH"));
});

test("a CLI that does not answer in time is given up on", async () => {
  await install("codex", `setTimeout(() => {}, 30_000);`);

  await assert.rejects(
    codex({ ...request, timeoutSeconds: 0.2 }),
    new ProviderError("codex gave no answer within 0.2s"),
  );
});

test("output that is not the expected JSON is reported", async () => {
  await install("claude", `console.log("Welcome to the interactive setup");`);

  await assert.rejects(claude(request), /interactive setup/);
});
