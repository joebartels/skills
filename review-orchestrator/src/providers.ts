/**
 * Run one read-only task with a schema-constrained answer on a vendor's headless CLI.
 *
 * A subscription sign-in works only through its vendor's own CLI, so every
 * provider is a subprocess call. Each provider is a function named after the
 * executable it runs.
 */

import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The CLI did not produce an answer matching the schema. */
export class ProviderError extends Error {}

export type JsonObject = Record<string, unknown>;

export interface Request {
  prompt: string;
  /**
   * JSON Schema of the answer. Codex accepts only objects that require every
   * property and set additionalProperties to false.
   */
  schema: JsonObject;
  /** The directory the agent works in and may read. */
  cwd: string;
  /** Omit to leave the CLI's own default. */
  model?: string;
  effort?: string;
  /** Defaults to ten minutes. */
  timeoutSeconds?: number;
}

export interface Result {
  output: JsonObject;
  /** Token counts as the CLI reported them; field names differ by provider. */
  usage: JsonObject;
  /** The CLI's stdout. */
  raw: string;
}

export type Provider = (request: Request) => Promise<Result>;

export async function claude(request: Request): Promise<Result> {
  const run = await execute(
    "claude",
    [
      "--print", "--output-format", "json",
      // Restricted mode drops the command-running tools and ignores user and
      // project settings; the tool list then leaves nothing that can write.
      "--restricted", "--tools", "Read,Glob,Grep",
      "--strict-mcp-config", "--no-session-persistence",
      ...modelOptions(request),
      "--json-schema", JSON.stringify(request.schema),
      request.prompt,
    ],
    request,
  );
  const envelope = parseEnvelope(run);
  const output = envelope.structured_output;
  if (envelope.is_error || !isObject(output)) {
    throw new ProviderError(nonEmptyText(envelope.result) ?? detail(run));
  }
  return { output, usage: objectOrEmpty(envelope.usage), raw: run.stdout };
}

export async function codex(request: Request): Promise<Result> {
  const scratch = await mkdtemp(join(tmpdir(), "review-orchestrator-"));
  try {
    const schema = join(scratch, "schema.json");
    const answer = join(scratch, "answer.json");
    await writeFile(schema, JSON.stringify(request.schema));
    const run = await execute(
      "codex",
      [
        "exec", "--json", "--ephemeral", "--ignore-user-config",
        "--skip-git-repo-check", "--sandbox", "read-only",
        ...modelOptions(request),
        "--output-schema", schema,
        "--output-last-message", answer,
        request.prompt,
      ],
      request,
    );
    const output = parseJson(await readFile(answer, "utf8").catch(() => ""));
    if (run.status !== 0 || !isObject(output)) throw new ProviderError(detail(run));
    return { output, usage: codexUsage(run.stdout), raw: run.stdout };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

export async function agy(request: Request): Promise<Result> {
  const run = await execute(
    "agy",
    [
      "--print", request.prompt, "--output-format", "json",
      // Default mode asks before every edit and command. A headless run
      // cannot answer, so the CLI denies them and carries on.
      "--mode", "default",
      ...modelOptions(request),
      "--json-schema", JSON.stringify(request.schema),
    ],
    request,
  );
  const envelope = parseEnvelope(run);
  const output = envelope.structured_output;
  if (envelope.status !== "SUCCESS" || !isObject(output)) {
    const reason = envelope.error ?? envelope.response;
    throw new ProviderError(reason ? describe(reason) : detail(run));
  }
  return { output, usage: objectOrEmpty(envelope.usage), raw: run.stdout };
}

export const PROVIDERS: Record<string, Provider> = { claude, codex, agy };

interface Finished {
  command: string;
  status: number | null;
  stdout: string;
  stderr: string;
}

function execute(command: string, args: string[], request: Request): Promise<Finished> {
  const seconds = request.timeoutSeconds ?? 600;
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: request.cwd, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
    const timer = setTimeout(() => {
      child.kill();
      reject(new ProviderError(`${command} gave no answer within ${seconds}s`));
    }, seconds * 1000);
    child.on("error", (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      const reason = error.code === "ENOENT" ? "is not installed or not on PATH" : `could not start: ${error.message}`;
      reject(new ProviderError(`${command} ${reason}`));
    });
    child.on("close", (status) => {
      clearTimeout(timer);
      resolve({ command, status, stdout, stderr });
    });
  });
}

function modelOptions(request: Request): string[] {
  return [
    ...(request.model ? ["--model", request.model] : []),
    ...(request.effort ? ["--effort", request.effort] : []),
  ];
}

/** The single JSON object a CLI prints, which it also does when the run fails. */
function parseEnvelope(run: Finished): JsonObject {
  const envelope = parseJson(run.stdout);
  if (!isObject(envelope)) throw new ProviderError(detail(run));
  return envelope;
}

function detail(run: Finished): string {
  const text = (run.stderr || run.stdout).trim();
  return text.slice(-500) || `${run.command} exited with status ${run.status}`;
}

/** Token counts from the last completed turn of Codex's JSONL event stream. */
function codexUsage(events: string): JsonObject {
  let usage: JsonObject = {};
  for (const line of events.split("\n")) {
    const event = parseJson(line);
    if (isObject(event) && event.type === "turn.completed" && isObject(event.usage)) usage = event.usage;
  }
  return usage;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function objectOrEmpty(value: unknown): JsonObject {
  return isObject(value) ? value : {};
}

function nonEmptyText(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

function describe(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}
