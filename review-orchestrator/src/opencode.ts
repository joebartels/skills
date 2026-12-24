/**
 * Run one read-only task with a schema-constrained answer on a model, through OpenCode.
 *
 * OpenCode holds the sign-ins and API keys, so the model id alone picks the
 * provider. Each call starts its own OpenCode server and stops it afterwards.
 */

import { createOpencode } from "@opencode-ai/sdk/v2";

/** OpenCode did not produce an answer matching the schema. */
export class OpencodeError extends Error {}

export type JsonObject = Record<string, unknown>;

export interface Request {
  prompt: string;
  /** JSON Schema of the answer. */
  schema: JsonObject;
  /** The directory the model works in and may read. */
  cwd: string;
  /** An OpenCode id of the form provider/model. Omit for OpenCode's default model. */
  model?: string;
  /** A reasoning effort the model supports, which OpenCode calls a variant. */
  effort?: string;
  /** Defaults to ten minutes. */
  timeoutSeconds?: number;
}

export interface Result {
  output: JsonObject;
  /** Token counts as OpenCode reported them. */
  usage: JsonObject;
  /** OpenCode's whole reply. */
  raw: string;
}

/** The shape of {@link opencode}, so callers can be tested without a model. */
export type Agent = (request: Request) => Promise<Result>;

export async function opencode(request: Request): Promise<Result> {
  const seconds = request.timeoutSeconds ?? 600;
  const [providerID, ...rest] = request.model?.split("/") ?? [];
  if (request.model && (!providerID || rest.length === 0)) {
    throw new OpencodeError(`model ids have the form provider/model, got ${request.model}`);
  }
  const { client, server } = await createOpencode({
    port: 0,
    timeout: 30_000,
    // OpenCode's defaults let a headless run edit files and run commands, and a
    // session waits forever on a permission it has to ask for. So everything
    // except reading and the tool that carries the answer is denied outright.
    config: { permission: { "*": "deny", read: "allow", glob: "allow", grep: "allow", StructuredOutput: "allow" } },
  }).catch((error: NodeJS.ErrnoException) => {
    const reason = error.code === "ENOENT" ? "is not installed or not on PATH" : `could not start: ${error.message}`;
    throw new OpencodeError(`opencode ${reason}`);
  });
  try {
    const signal = AbortSignal.timeout(seconds * 1000);
    const session = await client.session.create({ directory: request.cwd }, { signal, throwOnError: true });
    const reply = await client.session.prompt(
      {
        sessionID: session.data.id,
        directory: request.cwd,
        model: providerID ? { providerID, modelID: rest.join("/") } : undefined,
        variant: request.effort,
        format: { type: "json_schema", schema: request.schema },
        parts: [{ type: "text", text: request.prompt }],
      },
      { signal, throwOnError: true },
    );
    const { error, structured, tokens } = reply.data.info;
    if (error || !isObject(structured)) {
      throw new OpencodeError(error ? describe(error) : "the model returned no structured answer");
    }
    return { output: structured, usage: tokens, raw: JSON.stringify(reply.data) };
  } catch (error) {
    if (error instanceof OpencodeError) throw error;
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new OpencodeError(`no answer within ${seconds}s`);
    }
    throw new OpencodeError(error instanceof Error ? error.message : describe(error));
  } finally {
    server.close();
  }
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function describe(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}
