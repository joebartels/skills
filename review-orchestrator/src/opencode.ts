/**
 * Run one read-only task with a schema-constrained answer on a model, through OpenCode.
 *
 * OpenCode runs inside this process through its SDK. It keeps the sign-ins and
 * API keys, so the model id alone picks the vendor.
 */

import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { OpenCode } from "@opencode/sdk";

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

/**
 * The directory that holds this tool's OpenCode data, sign-ins included.
 *
 * It is separate from the OpenCode app's own data on purpose: a host that opens
 * a database resumes every unfinished session in it, so sharing the app's
 * database would run the user's own sessions inside this process.
 */
export function dataHome(): string {
  return join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "review-orchestrator");
}

const ANSWER = "answer";

// OpenCode's defaults let a session edit files and run commands. The last
// matching rule wins, so this leaves reading and the answer tool.
const READ_ONLY = [
  { action: "*", resource: "*", effect: "deny" as const },
  ...["read", "glob", "grep", ANSWER].map((action) => ({ action, resource: "*", effect: "allow" as const })),
];

export async function opencode(request: Request): Promise<Result> {
  const seconds = request.timeoutSeconds ?? 600;
  const timeout = AbortSignal.timeout(seconds * 1000);
  const signal = request.signal ? AbortSignal.any([timeout, request.signal]) : timeout;
  const model = parseModel(request.model);

  const data = join(dataHome(), "opencode");
  await mkdir(data, { recursive: true });

  let output: JsonObject | undefined;
  const host = await OpenCode.create({
    database: { path: join(data, "opencode.db") },
    // The reviewed repository must not be able to add plugins or tools.
    config: { project: false },
    plugins: [
      {
        id: "review-orchestrator",
        async setup(context) {
          // OpenCode has no schema option for a reply. A tool whose input is
          // the schema does the same job: OpenCode validates the arguments and
          // has the model correct them.
          await context.tool.transform((tools) =>
            tools.add({
              name: ANSWER,
              description: "Give your final answer. Call this once, when you are done.",
              input: request.schema,
              options: { codemode: false },
              async execute(input) {
                output = input as JsonObject;
                return { content: "Recorded." };
              },
            }),
          );
        },
      },
    ],
  });
  try {
    const session = await host.sessions.create(
      { location: { directory: request.cwd }, model, permissions: READ_ONLY },
      { signal },
    );
    try {
      await host.sessions.prompt(
        { sessionID: session.id, text: `${request.prompt}\n\nGive your final answer by calling the ${ANSWER} tool.` },
        { signal },
      );
      await host.experimental.session.wait({ sessionID: session.id }, { signal });
      const messages = await host.sessions.context({ sessionID: session.id });
      if (!output) {
        throw new OpencodeError(failure(messages) ?? `the model finished without calling the ${ANSWER} tool`);
      }
      const { tokens, cost } = await host.sessions.get({ sessionID: session.id });
      return { output, usage: { ...tokens, cost }, raw: JSON.stringify(messages) };
    } finally {
      // An unfinished session left in the database would resume on the next run.
      await host.sessions.remove({ sessionID: session.id });
    }
  } catch (error) {
    if (error instanceof OpencodeError) throw error;
    if (timeout.aborted) throw new OpencodeError(`no answer within ${seconds}s`);
    if (request.signal?.aborted) throw new OpencodeError("cancelled");
    throw new OpencodeError(error instanceof Error ? error.message : JSON.stringify(error));
  } finally {
    await host.close();
  }
}

function parseModel(model: string | undefined) {
  if (model === undefined) return undefined;
  const match = /^([^/#]+)\/([^#]+)(?:#(.+))?$/.exec(model);
  if (!match) throw new OpencodeError(`model ids have the form provider/model or provider/model#variant, got ${model}`);
  return { providerID: match[1]!, id: match[2]!, variant: match[3] };
}

/** The error a failed session recorded, such as an unknown model or a rejected sign-in. */
function failure(messages: ReadonlyArray<object>): string | undefined {
  for (const message of messages.toReversed()) {
    if ("error" in message && message.error) {
      const { type, message: text } = message.error as { type?: string; message?: string };
      return [type, text].filter(Boolean).join(": ") || JSON.stringify(message.error);
    }
  }
  return undefined;
}
