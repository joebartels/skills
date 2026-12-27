/** The file that says which model plays each role. */

import { readFile } from "node:fs/promises";

import type { Verdict } from "./review.ts";

/** The config file is missing or malformed. */
export class ConfigError extends Error {}

export interface Config {
  /** Model ids of the form provider/model#variant. Each one reviews the change independently and rates its own claims. */
  reviewers: string[];
  /** The verdicts shown as findings in the report. */
  report: Verdict[];
  /** Shell commands run in the checkout before the models read it, such as one that fetches dependency sources. */
  prepare: string[];
}

export async function loadConfig(path: string): Promise<Config> {
  let config: Record<string, unknown>;
  try {
    config = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    throw new ConfigError(`cannot read config ${path}: ${(error as Error).message}`);
  }
  const { reviewers, report = ["block", "advise"], prepare = [] } = config;
  if ("investigators" in config || "verifier" in config) {
    throw new ConfigError(`${path}: "investigators" and "verifier" are no longer roles. Name the models under "reviewers"`);
  }
  if (!Array.isArray(reviewers) || reviewers.length === 0 || !reviewers.every(isText)) {
    throw new ConfigError(`${path}: "reviewers" must be a list of at least one model id`);
  }
  if (!Array.isArray(report) || !report.every((verdict) => verdict === "block" || verdict === "advise")) {
    throw new ConfigError(`${path}: "report" may list "block" and "advise"`);
  }
  if (!Array.isArray(prepare) || !prepare.every(isText)) throw new ConfigError(`${path}: "prepare" must be a list of shell commands`);
  return { reviewers, report, prepare };
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}
