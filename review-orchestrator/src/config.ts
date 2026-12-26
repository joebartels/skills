/** The file that says which model plays each role. */

import { readFile } from "node:fs/promises";

import type { Verdict } from "./review.ts";

/** The config file is missing or malformed. */
export class ConfigError extends Error {}

/**
 * Model ids of the form provider/model#variant, for one of two ways to judge a claim.
 *
 * Reviewers each review the change and rate their own claims, and an optional
 * validator drops the ones not worth the author's time. Investigators each
 * raise claims for the verifier to rate, and a verifier from a different
 * vendor gives a more independent check.
 */
type Roles = { reviewers: string[]; validator?: string } | { investigators: string[]; verifier: string };

export type Config = Roles & {
  /** The verdicts shown as findings in the report. */
  report: Verdict[];
  /** Shell commands run in the checkout before the models read it, such as one that fetches dependency sources. */
  prepare: string[];
};

export async function loadConfig(path: string): Promise<Config> {
  let config: Record<string, unknown>;
  try {
    config = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    throw new ConfigError(`cannot read config ${path}: ${(error as Error).message}`);
  }
  const { report = ["block", "advise"], prepare = [] } = config;
  if (!Array.isArray(report) || !report.every((verdict) => verdict === "block" || verdict === "advise")) {
    throw new ConfigError(`${path}: "report" may list "block" and "advise"`);
  }
  if (!Array.isArray(prepare) || !prepare.every(isText)) throw new ConfigError(`${path}: "prepare" must be a list of shell commands`);
  return { ...roles(path, config), report, prepare };
}

function roles(path: string, { reviewers, validator, investigators, verifier }: Record<string, unknown>): Roles {
  if (reviewers !== undefined) {
    if (investigators !== undefined || verifier !== undefined) {
      throw new ConfigError(`${path}: give either "reviewers", or "investigators" and "verifier"`);
    }
    if (!isModels(reviewers)) throw new ConfigError(`${path}: "reviewers" must be a list of at least one model id`);
    if (validator !== undefined && !isText(validator)) throw new ConfigError(`${path}: "validator" must be a model id`);
    return validator === undefined ? { reviewers } : { reviewers, validator };
  }
  if (validator !== undefined) throw new ConfigError(`${path}: "validator" goes with "reviewers"`);
  if (!isModels(investigators)) throw new ConfigError(`${path}: "investigators" must be a list of at least one model id`);
  if (!isText(verifier)) throw new ConfigError(`${path}: "verifier" must be a model id`);
  return { investigators, verifier };
}

function isModels(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.every(isText);
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}
