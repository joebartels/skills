/** The file that says which model plays each role. */

import { readFile } from "node:fs/promises";

import type { Verdict } from "./review.ts";

/** The config file is missing or malformed. */
export class ConfigError extends Error {}

export interface Config {
  /** Model ids of the form provider/model#variant. Each one investigates the change independently. */
  investigators: string[];
  /** The model that judges the investigators' claims. A different vendor gives a more independent check. */
  verifier: string;
  /** The verdicts shown as findings in the report. */
  report: Verdict[];
  /** Shell commands run in the checkout before the models read it, such as one that fetches dependency sources. */
  prepare: string[];
}

export async function loadConfig(path: string): Promise<Config> {
  let config: Partial<Config>;
  try {
    config = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    throw new ConfigError(`cannot read config ${path}: ${(error as Error).message}`);
  }
  const { investigators, verifier, report = ["block", "advise"], prepare = [] } = config;
  if (!Array.isArray(investigators) || investigators.length === 0 || !investigators.every(isText)) {
    throw new ConfigError(`${path}: "investigators" must be a list of at least one model id`);
  }
  if (!isText(verifier)) throw new ConfigError(`${path}: "verifier" must be a model id`);
  if (!Array.isArray(report) || !report.every((verdict) => verdict === "block" || verdict === "advise")) {
    throw new ConfigError(`${path}: "report" may list "block" and "advise"`);
  }
  if (!Array.isArray(prepare) || !prepare.every(isText)) throw new ConfigError(`${path}: "prepare" must be a list of shell commands`);
  return { investigators, verifier, report, prepare };
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}
