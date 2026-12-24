// The OpenCode call against a stand-in `opencode` executable that serves its HTTP API.

import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import { opencode, OpencodeError, type Request } from "../src/opencode.ts";

const SCHEMA = {
  type: "object",
  properties: { token: { type: "string" } },
  required: ["token"],
  additionalProperties: false,
};

const originalPath = process.env.PATH;
let bin: string;
let request: Request;

beforeEach(async () => {
  bin = await mkdtemp(join(tmpdir(), "review-orchestrator-test-"));
  process.env.PATH = `${bin}${delimiter}${originalPath}`;
  request = { prompt: "find the token", schema: SCHEMA, cwd: bin, model: "openai/some-model", effort: "high" };
});

afterEach(async () => {
  process.env.PATH = originalPath;
  await rm(bin, { recursive: true, force: true });
});

/** Installs a server that records the config it started with and the prompt it was sent. */
async function install(onPrompt: string): Promise<void> {
  const executable = join(bin, "opencode");
  await writeFile(
    executable,
    `#!${process.execPath}
    const fs = require("node:fs");
    const http = require("node:http");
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
      console.log("opencode server listening on http://127.0.0.1:" + server.address().port));`,
  );
  await chmod(executable, 0o755);
}

async function recorded() {
  return JSON.parse(await readFile(join(bin, "opencode.record"), "utf8"));
}

test("returns the structured answer from a session that can only read", async () => {
  await install(
    `response.end(JSON.stringify({ info: { structured: { token: "abc" }, tokens: { input: 3 } }, parts: [] }));`,
  );

  const result = await opencode(request);

  assert.deepEqual(result.output, { token: "abc" });
  assert.deepEqual(result.usage, { input: 3 });
  const { config, prompt } = await recorded();
  assert.deepEqual(prompt.model, { providerID: "openai", modelID: "some-model" });
  assert.equal(prompt.variant, "high");
  assert.deepEqual(prompt.format, { type: "json_schema", schema: SCHEMA });
  assert.deepEqual(prompt.parts, [{ type: "text", text: "find the token" }]);
  assert.equal(config.permission["*"], "deny");
  assert.equal(config.permission.edit, undefined);
  assert.equal(config.permission.bash, undefined);
});

test("keeps the slashes of a model id that has its own", async () => {
  await install(`response.end(JSON.stringify({ info: { structured: { token: "abc" }, tokens: {} }, parts: [] }));`);

  await opencode({ ...request, model: "openrouter/vendor/some-model" });

  assert.deepEqual((await recorded()).prompt.model, { providerID: "openrouter", modelID: "vendor/some-model" });
});

test("leaves the model to OpenCode when none is given", async () => {
  await install(`response.end(JSON.stringify({ info: { structured: { token: "abc" }, tokens: {} }, parts: [] }));`);

  await opencode({ prompt: "find the token", schema: SCHEMA, cwd: bin });

  assert.equal((await recorded()).prompt.model, undefined);
});

test("reports the error a session ends with", async () => {
  await install(`response.end(JSON.stringify({
    info: { error: { name: "ProviderAuthError", data: { message: "not connected" } }, tokens: {} }, parts: [] }));`);

  await assert.rejects(opencode(request), /ProviderAuthError.*not connected/);
});

test("rejects a model id without a provider", async () => {
  await assert.rejects(opencode({ ...request, model: "some-model" }), /provider\/model/);
});

test("gives up on a session that does not answer in time", async () => {
  await install("");

  await assert.rejects(opencode({ ...request, timeoutSeconds: 0.5 }), new OpencodeError("no answer within 0.5s"));
});

test("says when OpenCode is not installed", async () => {
  process.env.PATH = bin;

  await assert.rejects(opencode(request), new OpencodeError("opencode is not installed or not on PATH"));
});
