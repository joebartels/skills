/**
 * Run one read-only task with a schema-constrained answer on a model, through OpenCode.
 *
 * The call goes to the OpenCode service that the user's own OpenCode runs in the
 * background. That service holds the sign-ins and API keys, so the model id
 * alone picks the vendor and nothing is signed in separately.
 */

import { OpenCode } from "@opencode/client";
import { Service } from "@opencode/client/service";
import { Ajv } from "ajv";

/** OpenCode did not produce an answer matching the schema. */
export class OpencodeError extends Error {}

export type JsonObject = Record<string, unknown>;

export interface Request {
  prompt: string;
  /** JSON Schema of the answer. */
  schema: JsonObject;
  /** The directory the model works in and may read. */
  cwd: string;
  /**
   * An OpenCode id of the form provider/model, or provider/model#variant to
   * pick a reasoning effort. Omit for OpenCode's default model.
   */
  model?: string;
  /** Defaults to ten minutes. */
  timeoutSeconds?: number;
  /** Cancels the call. */
  signal?: AbortSignal;
}

export interface Result {
  output: JsonObject;
  /** Token counts and cost as OpenCode reported them. */
  usage: JsonObject;
  /** The session's messages. */
  raw: string;
}

/** The shape of {@link opencode}, so callers can be tested without a model. */
export type Agent = (request: Request) => Promise<Result>;

// OpenCode's defaults let a session edit files and run commands. The last
// matching rule wins, so this leaves reading.
const READ_ONLY = [
  { action: "*", resource: "*", effect: "deny" as const },
  ...["read", "glob", "grep"].map((action) => ({ action, resource: "*", effect: "allow" as const })),
];

/** How many times the model is asked to fix an answer that does not match the schema. */
const CORRECTIONS = 2;

/**
 * Runs one request in an OpenCode session of its own and returns the validated answer.
 *
 * `patienceSeconds` is how long one HTTP request waits for the model before it is sent again.
 * Node's fetch gives up on a response after five minutes, so it stays below that. Tests shorten it.
 */
export async function opencode(request: Request, patienceSeconds = 240): Promise<Result> {
  const seconds = request.timeoutSeconds ?? 600;
  const timeout = AbortSignal.timeout(seconds * 1000);
  const signal = request.signal ? AbortSignal.any([timeout, request.signal]) : timeout;
  const model = parseModel(request.model);
  const ajv = new Ajv({ allErrors: true });
  const matches = ajv.compile(request.schema);

  try {
    // Starts the service only when none is running, as the opencode command itself does.
    const endpoint = await Service.ensure().catch((error: Error) => {
      throw new OpencodeError(`cannot reach or start the OpenCode service: ${error.message}`);
    });
    const client = OpenCode.make({ baseUrl: endpoint.url, headers: Service.headers(endpoint) });
    const session = await client.session.create(
      { location: { directory: request.cwd }, model, permissions: READ_ONLY },
      { signal },
    );
    try {
      // OpenCode has no schema option for a reply, so the schema travels in the
      // prompt and the answer is checked here.
      let text =
        `${request.prompt}\n\nEnd your reply with your answer as one JSON object in a \`\`\`json block. ` +
        `It must match this JSON Schema:\n${JSON.stringify(request.schema)}`;
      for (let attempt = 0; ; attempt++) {
        await client.session.prompt({ sessionID: session.id, text }, { signal });
        await finished(client, session.id, signal, patienceSeconds);
        const messages = await client.session.context({ sessionID: session.id });
        const failed = failure(messages);
        if (failed) throw new OpencodeError(failed);

        const output = answer(messages);
        if (matches(output)) {
          const { tokens, cost } = await client.session.get({ sessionID: session.id });
          return { output: output as JsonObject, usage: { ...tokens, cost }, raw: JSON.stringify(messages) };
        }
        const problem = output === undefined ? "it has no JSON object" : ajv.errorsText(matches.errors);
        if (attempt === CORRECTIONS) throw new OpencodeError(`the model's answer does not match the schema: ${problem}`);
        text = `Your answer was not accepted: ${problem}. Reply with the corrected JSON object in a \`\`\`json block.`;
      }
    } finally {
      // Removing the session also stops it when the call timed out or was cancelled.
      await client.session.remove({ sessionID: session.id });
    }
  } catch (error) {
    if (error instanceof OpencodeError) throw error;
    if (timeout.aborted) throw new OpencodeError(`no answer within ${seconds}s`);
    if (request.signal?.aborted) throw new OpencodeError("cancelled");
    throw new OpencodeError(error instanceof Error ? error.message : JSON.stringify(error));
  }
}

/** Waits for the session to finish its turn, however long the model takes. */
async function finished(client: ReturnType<typeof OpenCode.make>, sessionID: string, signal: AbortSignal, patienceSeconds: number) {
  for (;;) {
    const patience = AbortSignal.timeout(patienceSeconds * 1000);
    try {
      return await client.experimental.session.wait({ sessionID }, { signal: AbortSignal.any([signal, patience]) });
    } catch (error) {
      // Only this request ran out of patience. The session is still working, so wait for it again.
      if (signal.aborted || !patience.aborted) throw error;
    }
  }
}

function parseModel(model: string | undefined) {
  if (model === undefined) return undefined;
  const match = /^([^/#]+)\/([^#]+)(?:#(.+))?$/.exec(model);
  if (!match) throw new OpencodeError(`model ids have the form provider/model or provider/model#variant, got ${model}`);
  return { providerID: match[1]!, id: match[2]!, variant: match[3] };
}

type Message = Awaited<ReturnType<ReturnType<typeof OpenCode.make>["session"]["context"]>>[number];

/** The error a failed turn recorded, such as an unknown model or a rejected sign-in. */
function failure(messages: Message[]): string | undefined {
  const last = messages.at(-1);
  if (last?.type !== "idle" || last.outcome === "succeeded") return undefined;
  for (const message of messages.toReversed()) {
    if ("error" in message && message.error) {
      const { type, message: text } = message.error as { type?: string; message?: string };
      return [type, text].filter(Boolean).join(": ") || JSON.stringify(message.error);
    }
  }
  return `the session ended as ${last.outcome}`;
}

/** The JSON value in the last fenced block of the model's final message, or the whole message when it has no block. */
function answer(messages: Message[]): unknown {
  const final = messages.findLast((message) => message.type === "assistant");
  const text = final?.content.map((part) => (part.type === "text" ? part.text : "")).join("") ?? "";
  const block = [...text.matchAll(/```(?:json)?\s*\n([^]*?)```/g)].at(-1);
  try {
    return JSON.parse(block ? block[1]! : text);
  } catch {
    return undefined;
  }
}
