/**
 * Score review configurations against cases with known answers.
 *
 * A case is a change in a git repository plus labels: the defects a review
 * should report, and the things that look like defects and are not. A model
 * matches each claim to a label. Everything after that is counting.
 */

import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";

import type { Config } from "./config.ts";
import { review } from "./graph.ts";
import { type Agent, type JsonObject, OpencodeError } from "./opencode.ts";
import type { JudgedClaim, Review } from "./review.ts";
import { stored } from "./store.ts";
import { freeze, git, release, type Target } from "./target.ts";

/** A case file is missing or malformed. */
export class CaseError extends Error {}

export interface Label {
  id: string;
  /** False for something a review might report that is not a defect. */
  defect: boolean;
  /** The cause, where it is and what it leads to. */
  summary: string;
}

export interface Case {
  name: string;
  /** The git repository that holds both commits: a path, or a URL to clone. */
  repository: string;
  base: string;
  head: string;
  labels: Label[];
}

/** One case as one configuration reviewed it. */
export interface Outcome {
  case: string;
  /** Why there is no review, when a model failed. */
  error?: string;
  review?: Review;
  /** The label each claim matches, by claim ID. A claim that matches no label is absent. */
  matches: Record<string, string>;
  /** What the review's own model calls used. Grading is not counted. */
  usage: Usage;
}

export interface Usage {
  input: number;
  output: number;
  cost: number;
}

/** Loads every `<name>.json` in a directory. A relative `repository` path is resolved against the directory. */
export async function loadCases(directory: string): Promise<Case[]> {
  const files = await readdir(directory).catch((error: Error) => {
    throw new CaseError(`cannot read cases in ${directory}: ${error.message}`);
  });
  const names = files.filter((file) => file.endsWith(".json")).sort();
  if (names.length === 0) throw new CaseError(`${directory} has no case files`);
  return Promise.all(names.map((file) => loadCase(directory, file)));
}

async function loadCase(directory: string, file: string): Promise<Case> {
  const path = join(directory, file);
  const invalid = (problem: string) => new CaseError(`${path}: ${problem}`);
  let parsed: Partial<Case>;
  try {
    parsed = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    throw invalid((error as Error).message);
  }
  const { repository, base, head, labels } = parsed;
  if (!isText(repository) || !isText(base) || !isText(head)) {
    throw invalid('"repository", "base" and "head" must be text');
  }
  const isLabel = (label: Label) => isText(label?.id) && typeof label.defect === "boolean" && isText(label.summary);
  if (!Array.isArray(labels) || !labels.every(isLabel)) {
    throw invalid('"labels" must be a list of {"id", "defect", "summary"}');
  }
  if (new Set(labels.map((label) => label.id)).size < labels.length) throw invalid("two labels share an id");
  return { name: basename(file, ".json"), repository: isUrl(repository) ? repository : resolve(directory, repository), base, head, labels };
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

const isUrl = (repository: string) => repository.includes("://");

/** Returns where a case's repository is on disk. One named by URL is cloned into the cache the first time. */
async function local(repository: string, cache: string): Promise<string> {
  if (!isUrl(repository)) return repository;
  const directory = join(cache, repository.replace(/[^\w.-]+/g, "-"));
  // File contents are left out of the clone. Git fetches those of the reviewed commits when it needs them.
  if (!existsSync(directory)) await git(".", "clone", "--quiet", "--bare", "--filter=blob:none", repository, directory);
  return directory;
}

/**
 * Reviews one case with one configuration and matches its claims to the labels.
 *
 * A model failure is recorded on the outcome instead of thrown, so that the
 * case counts against the configuration and the other cases still run.
 * Saved steps and cloned repositories are kept under `out`.
 */
export async function evaluate(kase: Case, config: Config, grader: string, agent: Agent, out: string): Promise<Outcome> {
  const usage: Usage = { input: 0, output: 0, cost: 0 };
  const repository = await local(kase.repository, join(out, "repositories"));
  const target = await freeze(repository, kase.base, kase.head);
  try {
    const saved = stored(agent, join(out, "steps"), target.head);
    const metered: Agent = async (request) => {
      const result = await saved(request);
      for (const key of ["input", "output", "cost"] as const) usage[key] += Number(result.usage[key]) || 0;
      return result;
    };
    const result = await review(target, config, metered);
    return { case: kase.name, review: result, matches: await grade(saved, target, kase.labels, result.claims, grader), usage };
  } catch (error) {
    if (!(error instanceof OpencodeError)) throw error;
    return { case: kase.name, error: error.message, matches: {}, usage };
  } finally {
    await release(repository, target);
  }
}

/** Asks one model which label, if any, each claim describes. It does not see the verdicts. */
export async function grade(agent: Agent, target: Target, labels: Label[], claims: JudgedClaim[], model: string): Promise<Record<string, string>> {
  if (labels.length === 0 || claims.length === 0) return {};
  const schema: JsonObject = {
    type: "object",
    properties: {
      matches: {
        type: "array",
        items: {
          type: "object",
          properties: {
            claim: { type: "string", enum: claims.map((claim) => claim.id) },
            label: { type: "string", enum: [...labels.map((label) => label.id), ""] },
          },
          required: ["claim", "label"],
          additionalProperties: false,
        },
      },
    },
    required: ["matches"],
    additionalProperties: false,
  };
  const shown = claims.map(({ id, title, evidence, trigger, consequence }) => ({ id, title, evidence, trigger, consequence }));
  const json = (value: unknown) => `\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\``;
  const prompt = [
    await readFile(new URL("../prompts/grade.md", import.meta.url), "utf8"),
    `## Labels\n\n${json(labels.map(({ id, summary }) => ({ id, summary })))}`,
    `## Claims\n\n${json(shown)}`,
  ].join("\n\n");
  const { matches } = (await agent({ prompt, schema, cwd: target.worktree, model })).output as {
    matches: { claim: string; label: string }[];
  };
  return Object.fromEntries(matches.filter((match) => match.label).map((match) => [match.claim, match.label]));
}

/** A reported finding and the labels that it, or a claim marked as its duplicate, matches. */
interface Finding {
  claim: JudgedClaim;
  labels: Label[];
}

/** What one outcome amounts to once its claims are counted against the case's labels. */
interface Tally {
  defects: Label[];
  /** Defects that an investigator claimed, whatever the verifier then decided. */
  found: Label[];
  /** Defects that a finding in the report matches. */
  reported: Label[];
  findings: Finding[];
}

function tally(kase: Case, outcome: Outcome, config: Config): Tally {
  const claims = outcome.review?.claims ?? [];
  const matched = (group: JudgedClaim[]) =>
    kase.labels.filter((label) => group.some((claim) => outcome.matches[claim.id] === label.id));
  const findings = config.report
    .flatMap((verdict) => claims.filter((claim) => claim.verdict === verdict))
    .map((claim) => ({ claim, labels: matched(claims.filter((other) => other === claim || other.duplicate_of === claim.id)) }));
  const reported = new Set(findings.flatMap((finding) => finding.labels));
  const defects = kase.labels.filter((label) => label.defect);
  return { defects, found: matched(claims).filter((label) => label.defect), reported: defects.filter((label) => reported.has(label)), findings };
}

const isFalseAlarm = (finding: Finding) => finding.labels.length > 0 && finding.labels.every((label) => !label.defect);
const isUnlabelled = (finding: Finding) => finding.labels.length === 0;

/** The results of one configuration over every case, in the order of the cases. */
export interface Run {
  name: string;
  config: Config;
  outcomes: Outcome[];
}

/** Renders the table that compares the runs, then what a person should look at in each. */
export function scorecard(cases: Case[], runs: Run[]): string {
  const tallies = runs.map((run) => run.outcomes.map((outcome, index) => tally(cases[index]!, outcome, run.config)));
  const columns = runs.map((run, index) => measures(run, tallies[index]!));
  const lines = [
    `| Measure | ${runs.map((run) => run.name).join(" | ")} |`,
    `|---|${runs.map(() => "---").join("|")}|`,
    ...columns[0]!.map(([measure], row) => `| ${measure} | ${columns.map((column) => column[row]![1]).join(" | ")} |`),
  ];
  runs.forEach((run, index) => {
    const notes = run.outcomes.flatMap((outcome, position) => notesFor(outcome, tallies[index]![position]!));
    if (notes.length > 0) lines.push("", `## ${run.name}`, "", ...notes.map((note) => `- ${note}`));
  });
  return `${lines.join("\n")}\n`;
}

/** The scorecard rows for one run, as pairs of measure and value. */
function measures(run: Run, tallies: Tally[]): [string, string][] {
  const sum = (numbers: number[]) => numbers.reduce((total, number) => total + number, 0);
  const of = (part: number, whole: number) => `${part} of ${whole}`;
  const complete = run.outcomes.map((outcome) => outcome.review?.complete === true);
  const defects = sum(tallies.map((one) => one.defects.length));
  const findings = tallies.flatMap((one) => one.findings);
  // A case without a defect is clean only when its review finished and reported nothing.
  const controls = tallies.flatMap((one, index) => (one.defects.length === 0 ? [complete[index] && one.findings.length === 0] : []));
  const used = (key: keyof Usage) => sum(run.outcomes.map((outcome) => outcome.usage[key]));
  return [
    ["Reviews completed", of(complete.filter(Boolean).length, complete.length)],
    ["Defects claimed by an investigator", of(sum(tallies.map((one) => one.found.length)), defects)],
    ["Defects reported", of(sum(tallies.map((one) => one.reported.length)), defects)],
    ["Findings reported", String(findings.length)],
    ["Findings that match a non-defect", String(findings.filter(isFalseAlarm).length)],
    ["Findings that match no label", String(findings.filter(isUnlabelled).length)],
    ["Cases without a defect left clean", of(controls.filter(Boolean).length, controls.length)],
    ["Tokens in and out", `${used("input")} and ${used("output")}`],
    ["Cost", `$${used("cost").toFixed(2)}`],
  ];
}

function notesFor(outcome: Outcome, counted: Tally): string[] {
  if (outcome.error !== undefined) return [`${outcome.case}: failed, ${outcome.error}`];
  const named = (finding: Finding) => `${outcome.case} ${finding.claim.id}, ${finding.claim.title}`;
  return [
    ...(outcome.review?.complete ? [] : [`${outcome.case}: the review is incomplete`]),
    ...counted.defects.filter((label) => !counted.found.includes(label)).map((label) => `${outcome.case}: no claim for ${label.id}`),
    ...counted.found.filter((label) => !counted.reported.includes(label)).map((label) => `${outcome.case}: ${label.id} was claimed and not reported`),
    ...counted.findings.filter(isFalseAlarm).map((finding) => `${named(finding)}: matches ${finding.labels.map((label) => label.id).join(", ")}, which is not a defect`),
    ...counted.findings.filter(isUnlabelled).map((finding) => `${named(finding)}: matches no label, so judge it and add one`),
  ];
}
