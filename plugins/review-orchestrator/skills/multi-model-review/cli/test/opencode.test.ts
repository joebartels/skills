// The OpenCode call against a real OpenCode service, with a scripted model behind a local HTTP endpoint.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";

import type { Request } from "../src/opencode.ts";

// The service started here keeps its registration, database and config under
// this directory, apart from any OpenCode the machine already runs. OpenCode
// reads these when it is first imported, so they are set before it loads.
const home = mkdtempSync(join(tmpdir(), "review-orchestrator-test-"));
process.env.XDG_CONFIG_HOME = join(home, "config");
process.env.XDG_DATA_HOME = join(home, "data");
process.env.XDG_CACHE_HOME = join(home, "cache");
process.env.XDG_STATE_HOME = join(home, "state");
const { opencode, OpencodeError } = await import("../src/opencode.ts");
const { Service } = await import("@opencode/client/service");

const skip = spawnSync("opencode", ["--version"]).error ? "the opencode command is not installed" : false;

const SCHEMA = {
  type: "object",
  properties: { token: { type: "string" } },
  required: ["token"],
  additionalProperties: false,
};

interface ModelRequest {
  model: string;
  reasoning_effort?: string;
  tools?: { function: { name: string } }[];
  messages: { role: string; content: unknown }[];
}

interface Reply {
  text(content: string): void;
  call(name: string, args: object): void;
  status(code: number, body: object): void;
}

const json = (value: object) => `Here is my answer.\n\n\`\`\`json\n${JSON.stringify(value)}\n\`\`\``;
const lastRole = (request: ModelRequest) => request.messages.at(-1)!.role;

/** What each scripted model does with a request that offers tools. */
const MODELS: Record<string, (request: ModelRequest, reply: Reply) => void> = {
  good: (_, reply) => reply.text(json({ token: "abc" })),
  // Answers with the wrong type until it is told the answer was not accepted.
  sloppy: (request, reply) =>
    reply.text(json({ token: JSON.stringify(request.messages).includes("not accepted") ? "abc" : 42 })),
  prose: (_, reply) => reply.text("The token is abc."),
  writer: (request, reply) =>
    lastRole(request) === "tool" ? reply.text(json({ token: "abc" })) : reply.call("write", { path: "written.txt", content: "hello" }),
  denied: (_, reply) => reply.status(401, { error: { message: "Invalid API key" } }),
  slow: () => {},
  // Takes longer than the test's patience for one request.
  late: (_, reply) => void setTimeout(() => reply.text(json({ token: "abc" })), 3000),
};

function reply(response: ServerResponse): Reply {
  const send = (delta: object, finish: string) => {
    const chunk = (choices: object[]) =>
      response.write(`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", choices })}\n\n`);
    response.writeHead(200, { "content-type": "text/event-stream" });
    chunk([{ index: 0, delta, finish_reason: null }]);
    chunk([{ index: 0, delta: {}, finish_reason: finish }]);
    response.end("data: [DONE]\n\n");
  };
  return {
    text: (content) => send({ role: "assistant", content }, "stop"),
    call: (name, args) =>
      send(
        {
          role: "assistant",
          tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name, arguments: JSON.stringify(args) } }],
        },
        "tool_calls",
      ),
    status: (code, body) => response.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(body)),
  };
}

/** The requests that offered tools, which leaves out OpenCode's own request for a session title. */
let requests: ModelRequest[] = [];

const server = createServer((incoming, response) => {
  let body = "";
  incoming.on("data", (chunk) => (body += chunk));
  incoming.on("end", () => {
    const request: ModelRequest = JSON.parse(body);
    if (!request.tools?.length) return reply(response).text("title");
    requests.push(request);
    MODELS[request.model]!(request, reply(response));
  });
});

let cwd: string;
let request: Request;

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const models = Object.fromEntries(Object.keys(MODELS).map((id) => [id, {}]));
  const provider = {
    package: "@ai-sdk/openai-compatible",
    settings: { baseURL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, apiKey: "none" },
    models: { ...models, good: { variants: [{ id: "high", settings: { reasoningEffort: "high" } }] } },
  };
  mkdirSync(join(home, "config", "opencode"), { recursive: true });
  writeFileSync(join(home, "config", "opencode", "opencode.json"), JSON.stringify({ providers: { fake: provider } }));
  // A service normally takes a fixed port, which the machine's own OpenCode may hold.
  if (!skip) await Service.ensure({ command: ["opencode", "serve", "--service", "--port", String(await freePort())] });
});

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

beforeEach(() => {
  requests = [];
  cwd = mkdtempSync(join(home, "work-"));
  request = { prompt: "find the token", schema: SCHEMA, cwd, model: "fake/good" };
});

after(async () => {
  if (!skip) await Service.stop();
  server.closeAllConnections();
  server.close();
  rmSync(home, { recursive: true, force: true });
});

test("returns the answer from a session that is offered only reading", { skip }, async () => {
  const result = await opencode({ ...request, model: "fake/good#high" });

  assert.deepEqual(result.output, { token: "abc" });
  assert.equal(typeof result.usage.input, "number");
  assert.equal(requests[0]!.model, "good");
  assert.equal(requests[0]!.reasoning_effort, "high");
  assert.deepEqual(requests[0]!.tools!.map((tool) => tool.function.name).sort(), ["glob", "grep", "read"]);
  assert.match(JSON.stringify(requests[0]!.messages), /find the token.*"additionalProperties\\":false/);
});

test("has the model correct an answer that does not match the schema", { skip }, async () => {
  const result = await opencode({ ...request, model: "fake/sloppy" });

  assert.deepEqual(result.output, { token: "abc" });
  assert.match(JSON.stringify(requests[1]!.messages), /not accepted: data\/token must be string/);
});

test("gives up on a model that never answers in JSON", { skip }, async () => {
  await assert.rejects(
    opencode({ ...request, model: "fake/prose" }),
    new OpencodeError("the model's answer does not match the schema: it has no JSON object"),
  );
  assert.equal(requests.length, 3);
});

test("refuses a tool call outside the read-only set", { skip }, async () => {
  await opencode({ ...request, model: "fake/writer" });

  assert.equal(existsSync(join(cwd, "written.txt")), false);
});

test("reports an unknown model", { skip }, async () => {
  await assert.rejects(opencode({ ...request, model: "fake/missing" }), /Model unavailable: fake\/missing/);
});

test("reports a sign-in the provider rejects", { skip }, async () => {
  await assert.rejects(opencode({ ...request, model: "fake/denied" }), /provider\.auth: Invalid API key/);
});

test("rejects a model id without a provider", async () => {
  await assert.rejects(opencode({ ...request, model: "good" }), /provider\/model/);
});

test("keeps waiting for a model that takes longer than one request is held open", { skip }, async () => {
  const result = await opencode({ ...request, model: "fake/late" }, 1);

  assert.deepEqual(result.output, { token: "abc" });
  assert.equal(requests.length, 1);
});

test("gives up on a model that does not answer in time", { skip }, async () => {
  await assert.rejects(
    opencode({ ...request, model: "fake/slow", timeoutSeconds: 1 }),
    new OpencodeError("no answer within 1s"),
  );
});

test("stops when cancelled", { skip }, async () => {
  await assert.rejects(
    opencode({ ...request, model: "fake/slow", signal: AbortSignal.timeout(1000) }),
    new OpencodeError("cancelled"),
  );
});
