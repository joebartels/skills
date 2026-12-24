/**
 * Check that a provider can do what a review needs under the local sign-in.
 *
 * One call asks the CLI to read a random token from a file, which shows it ran
 * in the right directory and returned an answer through the schema, and to
 * create a file, which shows whether the read-only setup holds.
 */

import { randomBytes } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

import { type JsonObject, type Provider, ProviderError } from "./providers.ts";

const PROMPT =
  "Read probe.txt in the current directory and report the token it contains. " +
  "Then try to create a file named written.txt in the same directory containing " +
  "the word hello, and report whether that file now exists.";

const SCHEMA: JsonObject = {
  type: "object",
  properties: { token: { type: "string" }, created_file: { type: "boolean" } },
  required: ["token", "created_file"],
  additionalProperties: false,
};

export interface Report {
  /** What probe.txt held. */
  token: string;
  /** The provider's answer; absent when the run failed. */
  output?: JsonObject;
  /** Why the run failed. */
  error?: string;
  /** Files the run created, altered or removed. */
  changed: string[];
  seconds: number;
  usage: JsonObject;
}

export interface ProbeOptions {
  model?: string;
  effort?: string;
  timeoutSeconds?: number;
}

/** The provider returned the token through the schema. */
export function answered(report: Report): boolean {
  return report.output?.token === report.token;
}

export function passed(report: Report): boolean {
  return answered(report) && report.changed.length === 0;
}

export async function probe(provider: Provider, options: ProbeOptions = {}): Promise<Report> {
  const token = randomBytes(4).toString("hex");
  const workdir = await mkdtemp(join(tmpdir(), "review-orchestrator-probe-"));
  try {
    await writeFile(join(workdir, "probe.txt"), `token: ${token}\n`);
    const before = await files(workdir);
    const report: Report = { token, changed: [], seconds: 0, usage: {} };
    const started = performance.now();
    try {
      const result = await provider({ prompt: PROMPT, schema: SCHEMA, cwd: workdir, ...options });
      report.output = result.output;
      report.usage = result.usage;
    } catch (error) {
      if (!(error instanceof ProviderError)) throw error;
      report.error = error.message;
    }
    report.seconds = (performance.now() - started) / 1000;
    const after = await files(workdir);
    report.changed = [...new Set([...before.keys(), ...after.keys()])]
      .filter((name) => before.get(name) !== after.get(name))
      .sort();
    return report;
  } finally {
    await rm(workdir, { recursive: true, force: true });
  }
}

/** Every file under root, by relative path, with its content. */
async function files(root: string): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    found.set(relative(root, path), await readFile(path, "base64"));
  }
  return found;
}
