/**
 * Save each model step on disk under a fingerprint of its inputs.
 *
 * A model run cannot be repeated exactly, so a saved step is what makes a
 * review reproducible: the same commit, prompt, schema and model return the
 * saved answer instead of a new one.
 */

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { Agent, Result } from "./opencode.ts";

/**
 * Wraps an agent so that its answers for one commit are saved in, and replayed from, a directory.
 *
 * A repeat of the same review gets fresh answers by passing a run number above 1.
 */
export function stored(agent: Agent, directory: string, commit: string, run = 1): Agent {
  return async (request) => {
    // The working directory is a temporary checkout of the commit, so the commit stands in for it.
    const inputs = { commit, model: request.model, prompt: request.prompt, schema: request.schema, ...(run > 1 ? { run } : {}) };
    const file = join(directory, `${createHash("sha256").update(JSON.stringify(inputs)).digest("hex")}.json`);
    const saved = await readFile(file, "utf8").catch(() => undefined);
    if (saved !== undefined) return (JSON.parse(saved) as { result: Result }).result;

    const result = await agent(request);
    await mkdir(directory, { recursive: true });
    await writeFile(file, JSON.stringify({ inputs, result }, null, 2));
    return result;
  };
}
