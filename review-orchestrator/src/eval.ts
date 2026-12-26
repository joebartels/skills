/**
 * Score review configs against a benchmark of changes with known issues.
 *
 * A case is a change frozen at two commits, with the issues that people
 * found in it. Each config reviews each case, a model matches every claim
 * to a known issue, and everything after that is counting.
 */

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import type { Config } from "./config.ts";
import { review } from "./graph.ts";
import { type Agent, type JsonObject, OpencodeError } from "./opencode.ts";
import type { JudgedClaim, Review } from "./review.ts";
import { stored } from "./store.ts";
import { git, pin, prepare, release, type Target, TargetError } from "./target.ts";

/** The benchmark file is missing or malformed, or no case in it was selected. */
export class CaseError extends Error {}

/** Something a person or a reviewer raised about a case. Only a confirmed issue counts as one to find. */
export interface Issue {
  id: string;
  summary: string;
  /** `confirmed`, or `declined` and `false` for a known wrong finding. Any other status is not scored. */
  status: string;
  severity: "blocking" | "advice";
  file?: string;
  line?: number;
}

export interface Case {
  id: string;
  /** A GitHub repository as owner/name, or a URL that git can fetch from. */
  repo: string;
  base: string;
  head: string;
  /** The title of the pull request, which tells the reviewers what the change is for. */
  title?: string;
  group: string;
  quick: boolean;
  issues: Issue[];
}

/** Loads the cases of a benchmark file, keeping those in the group, and only the quick ones when asked. */
export async function loadCases(path: string, select: { group?: string; quick?: boolean } = {}): Promise<Case[]> {
  let cases: Case[];
  try {
    cases = (JSON.parse(await readFile(path, "utf8")) as { cases: Case[] }).cases;
  } catch (error) {
    throw new CaseError(`cannot read cases from ${path}: ${(error as Error).message}`);
  }
  const isText = (value: unknown) => typeof value === "string" && value.length > 0;
  const isIssue = (issue: Issue) => [issue?.id, issue?.summary, issue?.status, issue?.severity].every(isText);
  const isCase = (kase: Case) =>
    [kase?.id, kase?.repo, kase?.base, kase?.head].every(isText) && Array.isArray(kase.issues) && kase.issues.every(isIssue);
  if (!Array.isArray(cases)) throw new CaseError(`${path}: "cases" must be a list`);
  const broken = cases.find((kase) => !isCase(kase));
  if (broken) {
    throw new CaseError(`${path}: case ${broken?.id ?? "without an id"} lacks a repo, a commit, or an issue's id, summary, status or severity`);
  }
  const selected = cases.filter((kase) => (!select.group || kase.group === select.group) && (!select.quick || kase.quick));
  if (selected.length === 0) throw new CaseError(`${path}: no case matches the selection`);
  return selected;
}

/**
 * Returns a local repository that holds both commits of a case, fetching them when they are missing.
 *
 * Only the two commits are fetched, without history, so the fixes that came later are not on disk.
 */
async function fetched(kase: Case, cache: string): Promise<string> {
  const repository = join(cache, kase.repo.replace(/[^\w.-]+/g, "-"));
  if (!existsSync(repository)) await git(".", "init", "--quiet", "--bare", repository);
  const has = (commit: string) => git(repository, "cat-file", "-e", `${commit}^{commit}`).then(() => true, () => false);
  if (!((await has(kase.base)) && (await has(kase.head)))) {
    const source = kase.repo.includes("://") ? kase.repo : `https://github.com/${kase.repo}.git`;
    await git(repository, "fetch", "--quiet", "--depth=1", source, kase.base, kase.head);
  }
  return repository;
}

/** One review of one case by one config. */
export interface Outcome {
  case: string;
  run: number;
  /** Why there is no review, when a model or git failed. */
  error?: string;
  review?: Review;
  /** The issue each claim matches, by claim ID. A claim that matches no issue is absent. */
  matches: Record<string, string>;
  /** What the review's own model calls used. Matching is not counted. */
  usage: Usage;
}

export interface Usage {
  input: number;
  /** Input tokens read from the provider's cache, which `input` does not include. */
  cached: number;
  output: number;
  cost: number;
}

/**
 * Reviews one case with one config and matches its claims to the known issues.
 *
 * A failure is recorded on the outcome instead of thrown, so that the case
 * counts against the config and the other cases still run. Saved steps and
 * fetched repositories are kept under `out`.
 */
export async function evaluate(kase: Case, run: number, config: Config, grader: string, agent: Agent, out: string): Promise<Outcome> {
  const usage: Usage = { input: 0, cached: 0, output: 0, cost: 0 };
  let checkout: { repository: string; target: Target } | undefined;
  try {
    const repository = await fetched(kase, join(out, "repositories"));
    checkout = { repository, target: await pin(repository, kase.base, kase.head, kase.title ?? "") };
    const saved = stored(agent, join(out, "steps"), kase.head, run);
    const metered: Agent = async (request) => {
      const result = await saved(request);
      for (const key of ["input", "output", "cost"] as const) usage[key] += Number(result.usage[key]) || 0;
      usage.cached += Number((result.usage.cache as { read?: number } | undefined)?.read) || 0;
      return result;
    };
    const result = await review(await prepare(checkout.target, config.prepare), config, metered);
    const matches = await match(saved, checkout.target, kase.issues, result.claims, grader);
    return { case: kase.id, run, review: result, matches, usage };
  } catch (error) {
    if (!(error instanceof OpencodeError || error instanceof TargetError)) throw error;
    return { case: kase.id, run, error: error.message, matches: {}, usage };
  } finally {
    if (checkout) await release(checkout.repository, checkout.target);
  }
}

/** Asks one model which known issue, if any, each claim describes. It does not see the verdicts. */
export async function match(agent: Agent, target: Target, issues: Issue[], claims: JudgedClaim[], model: string): Promise<Record<string, string>> {
  if (issues.length === 0 || claims.length === 0) return {};
  const schema: JsonObject = {
    type: "object",
    properties: {
      matches: {
        type: "array",
        items: {
          type: "object",
          properties: {
            claim: { type: "string", enum: claims.map((claim) => claim.id) },
            issue: { type: "string", enum: [...issues.map((issue) => issue.id), ""] },
          },
          required: ["claim", "issue"],
          additionalProperties: false,
        },
      },
    },
    required: ["matches"],
    additionalProperties: false,
  };
  const json = (value: unknown) => `\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\``;
  const prompt = [
    await readFile(new URL("../prompts/match.md", import.meta.url), "utf8"),
    `## Known issues\n\n${json(issues.map(({ id, summary, file, line }) => ({ id, summary, file, line })))}`,
    `## Claims\n\n${json(claims.map(({ id, title, evidence, trigger, consequence }) => ({ id, title, evidence, trigger, consequence })))}`,
  ].join("\n\n");
  const { matches } = (await agent({ prompt, schema, cwd: target.worktree, model })).output as {
    matches: { claim: string; issue: string }[];
  };
  return Object.fromEntries(matches.filter((entry) => entry.issue).map((entry) => [entry.claim, entry.issue]));
}

/** A reported finding and the issues that it, or a claim marked as its duplicate, matches. */
interface Finding {
  claim: JudgedClaim;
  issues: Issue[];
}

/** What one outcome amounts to once its claims are counted against the case's issues. */
interface Tally {
  /** The confirmed issues of the case. */
  known: Issue[];
  /** Confirmed issues that a reviewer claimed, whether or not a validator then dropped the claim. */
  claimed: Issue[];
  /** Confirmed issues that a finding in the report matches. */
  found: Issue[];
  /** Confirmed issues that a blocking finding matches. */
  blocked: Issue[];
  findings: Finding[];
}

function tally(kase: Case, outcome: Outcome, config: Config): Tally {
  const claims = outcome.review?.claims ?? [];
  const matched = (group: JudgedClaim[]) =>
    kase.issues.filter((issue) => group.some((claim) => outcome.matches[claim.id] === issue.id));
  const findings = config.report
    .flatMap((verdict) => claims.filter((claim) => claim.verdict === verdict))
    .map((claim) => ({ claim, issues: matched(claims.filter((other) => other === claim || other.duplicate_of === claim.id)) }));
  const known = kase.issues.filter((issue) => issue.status === "confirmed");
  const matchedBy = (group: Finding[]) => known.filter((issue) => group.some((finding) => finding.issues.includes(issue)));
  return {
    known,
    claimed: matched(claims).filter((issue) => known.includes(issue)),
    found: matchedBy(findings),
    blocked: matchedBy(findings.filter(isBlocking)),
    findings,
  };
}

const isBlocking = (finding: Finding) => finding.claim.verdict === "block";
/** A finding is known to be wrong when it matches an issue that was declined or shown to be false. */
const isWrong = (finding: Finding) => finding.issues.some((issue) => issue.status === "declined" || issue.status === "false");
const isUnchecked = (finding: Finding) => finding.issues.length === 0;

/** The results of one config over the selected cases. */
export interface Run {
  name: string;
  config: Config;
  outcomes: Outcome[];
}

/** One line about an outcome, for progress output. */
export function progress(kase: Case, outcome: Outcome, config: Config): string {
  if (outcome.error !== undefined) return `${kase.id}: failed, ${outcome.error}`;
  const counted = tally(kase, outcome, config);
  const status = outcome.review?.complete ? "" : ", incomplete";
  const findings = `${counted.findings.length} ${counted.findings.length === 1 ? "finding" : "findings"}`;
  return `${kase.id}: ${findings}, ${counted.found.length} of ${counted.known.length} known issues found${status}`;
}

/** Renders the table that compares the runs. */
export function scorecard(cases: Case[], runs: Run[]): string {
  const columns = runs.map((run) => measures(run, tallies(cases, run)));
  return [
    `| Measure | ${runs.map((run) => run.name).join(" | ")} |`,
    `|---|${runs.map(() => "---").join("|")}|`,
    ...columns[0]!.map(([measure], row) => `| ${measure} | ${columns.map((column) => column[row]![1]).join(" | ")} |`),
    "",
  ].join("\n");
}

/** Lists, for each run, what a person should look at: failures, missed issues and unchecked findings. */
export function details(cases: Case[], runs: Run[]): string {
  return runs
    .map((run) => {
      const notes = tallies(cases, run).flatMap((counted, index) => notesFor(run.outcomes[index]!, counted));
      return [`## ${run.name}`, "", ...(notes.length > 0 ? notes.map((note) => `- ${note}`) : ["Nothing to look at."]), ""].join("\n");
    })
    .join("\n");
}

function tallies(cases: Case[], run: Run): Tally[] {
  const byId = new Map(cases.map((kase) => [kase.id, kase]));
  return run.outcomes.map((outcome) => tally(byId.get(outcome.case)!, outcome, run.config));
}

/** The scorecard rows for one run, as pairs of measure and value. */
function measures(run: Run, counted: Tally[]): [string, string][] {
  const sum = (numbers: number[]) => numbers.reduce((total, number) => total + number, 0);
  const of = (part: number, whole: number) => `${part} of ${whole}`;
  const severe = (issue: Issue) => issue.severity === "blocking";
  const mild = (issue: Issue) => !severe(issue);
  const issues = (pick: (one: Tally) => Issue[], test: (issue: Issue) => boolean) => sum(counted.map((one) => pick(one).filter(test).length));
  const complete = run.outcomes.map((outcome) => outcome.review?.complete === true);
  const findings = counted.flatMap((one) => one.findings);
  // Blocking findings are counted beside each total, because a blocker that should not be one costs the most.
  const blocking = (group: Finding[]) => `${group.length}, ${group.filter(isBlocking).length} of them blocking`;
  const clean = counted.filter((one) => one.known.length === 0);
  const used = (key: keyof Usage) => sum(run.outcomes.map((outcome) => outcome.usage[key]));
  return [
    ["Reviews completed", of(complete.filter(Boolean).length, complete.length)],
    ["Blocking issues claimed by a reviewer", of(issues((one) => one.claimed, severe), issues((one) => one.known, severe))],
    ["Blocking issues found", of(issues((one) => one.found, severe), issues((one) => one.known, severe))],
    ["Blocking issues marked blocking", of(issues((one) => one.blocked, severe), issues((one) => one.known, severe))],
    ["Advice issues found", of(issues((one) => one.found, mild), issues((one) => one.known, mild))],
    ["Advice issues marked blocking", of(issues((one) => one.blocked, mild), issues((one) => one.known, mild))],
    ["Findings reported", blocking(findings)],
    ["Wrong findings", blocking(findings.filter(isWrong))],
    ["Findings nobody has checked", blocking(findings.filter(isUnchecked))],
    ["Clean reviews with a blocking finding", of(clean.filter((one) => one.findings.some(isBlocking)).length, clean.length)],
    ["Tokens in, cached and out", `${used("input")}, ${used("cached")} and ${used("output")}`],
    ["Cost", `$${used("cost").toFixed(2)}`],
  ];
}

function notesFor(outcome: Outcome, counted: Tally): string[] {
  const name = outcome.run > 1 ? `${outcome.case} run ${outcome.run}` : outcome.case;
  if (outcome.error !== undefined) return [`${name}: failed, ${outcome.error}`];
  const titled = (finding: Finding) => `${name} ${finding.claim.id}, ${finding.claim.title}`;
  return [
    ...(outcome.review?.complete ? [] : [`${name}: the review is incomplete`]),
    ...counted.known.filter((issue) => !counted.claimed.includes(issue)).map((issue) => `${name}: no claim for ${issue.id}, ${issue.summary}`),
    ...counted.claimed.filter((issue) => !counted.found.includes(issue)).map((issue) => `${name}: ${issue.id} was claimed and not reported`),
    ...counted.findings.filter(isWrong).map((finding) => `${titled(finding)}: matches an issue that was declined or shown to be false`),
    ...counted.findings.filter(isUnchecked).map((finding) => `${titled(finding)}: matches no known issue, and nobody has checked it`),
  ];
}
