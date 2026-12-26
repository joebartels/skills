/**
 * The stages of a review.
 *
 * Models propose claims and judge them. Everything with an exact answer is
 * code: whether a quote exists, whether every claim got a verdict, and what
 * the verdicts add up to.
 *
 * A claim is judged in one of two ways. Investigators hand their claims to a
 * verifier, or reviewers rate their own and code merges the ones that land
 * on the same place. A validator can then drop the reviewers' findings that
 * are not worth the author's time.
 */

import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";

import type { Agent, JsonObject } from "./opencode.ts";
import type { Target } from "./target.ts";

export interface Evidence {
  /** Path relative to the repository root. */
  file: string;
  /** Line of the quote's first line at the head commit. */
  line: number;
  quote: string;
}

export const SEVERITIES = ["blocking", "advice"] as const;

/** A problem that a model reports in the change. */
export interface Claim {
  title: string;
  /** The first item is where the claim is anchored. */
  evidence: Evidence[];
  trigger: string;
  consequence: string;
  /** From an investigator, for the verifier. */
  contrary_evidence?: string;
  uncertainty?: string;
  /** From a reviewer, which rates its own claim. `by` is the reviewer's model. */
  severity?: (typeof SEVERITIES)[number];
  by?: string;
}

/** A claim whose evidence exists at the head commit. */
export interface PooledClaim extends Claim {
  id: string;
}

/** A claim discarded because its evidence could not be found. */
export interface DroppedClaim extends Claim {
  problem: string;
}

export const VERDICTS = ["block", "advise", "reject", "duplicate", "hold"] as const;
export type Verdict = (typeof VERDICTS)[number];

/** The verdict on one claim, from the verifier or from merging the reviewers' own ratings. */
export interface Decision {
  claim: string;
  verdict: Verdict;
  /** The claim this one repeats, when the verdict is duplicate. */
  duplicate_of: string;
  reason: string;
}

export interface JudgedClaim extends PooledClaim {
  /** Unverified means the verifier gave no usable verdict for the claim. */
  verdict: Verdict | "unverified";
  duplicate_of?: string;
  reason: string;
}

export interface Review {
  base: string;
  head: string;
  /** False when a claim is held or unverified, or an investigator failed, so an empty list of findings does not mean clean. */
  complete: boolean;
  claims: JudgedClaim[];
  dropped: DroppedClaim[];
  /** Investigators that failed, each with its error. Their claims are missing from the review. */
  failures: string[];
}

const text = { type: "string" };

/** The schema of a list of claims, each with the given fields beside the ones every claim has. */
const claimsSchema = (fields: JsonObject): JsonObject => ({
  type: "object",
  properties: {
    claims: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: text,
          evidence: {
            type: "array",
            minItems: 1,
            items: {
              type: "object",
              properties: { file: text, line: { type: "integer" }, quote: text },
              required: ["file", "line", "quote"],
              additionalProperties: false,
            },
          },
          trigger: text,
          consequence: text,
          ...fields,
        },
        required: ["title", "evidence", "trigger", "consequence", ...Object.keys(fields)],
        additionalProperties: false,
      },
    },
  },
  required: ["claims"],
  additionalProperties: false,
});

const CLAIMS_SCHEMA = claimsSchema({ contrary_evidence: text, uncertainty: text });
const RATED_CLAIMS_SCHEMA = claimsSchema({ severity: { type: "string", enum: SEVERITIES } });

const DECISIONS_SCHEMA: JsonObject = {
  type: "object",
  properties: {
    verdicts: {
      type: "array",
      items: {
        type: "object",
        properties: { claim: text, verdict: { type: "string", enum: VERDICTS }, duplicate_of: text, reason: text },
        required: ["claim", "verdict", "duplicate_of", "reason"],
        additionalProperties: false,
      },
    },
  },
  required: ["verdicts"],
  additionalProperties: false,
};

const VALIDATION_SCHEMA: JsonObject = {
  type: "object",
  properties: {
    verdicts: {
      type: "array",
      items: {
        type: "object",
        properties: { claim: text, keep: { type: "boolean" }, reason: text },
        required: ["claim", "keep", "reason"],
        additionalProperties: false,
      },
    },
  },
  required: ["verdicts"],
  additionalProperties: false,
};

async function prompt(name: string, target: Target, extra = ""): Promise<string> {
  const instructions = await readFile(new URL(`../prompts/${name}.md`, import.meta.url), "utf8");
  const list = (files: string[]) => files.map((file) => `- ${file}`).join("\n");
  return [
    instructions,
    "## Change under review",
    `Base commit: ${target.base}\nHead commit: ${target.head}`,
    ...(target.intent ? [`What the author says it does:\n\n${quoted(target.intent)}`] : []),
    `Changed files:\n${list(target.files.filter((file) => !target.leftOut.includes(file)))}`,
    ...(target.prepared.length > 0 ? [`These commands were run in the checkout before you started, so what they fetched is there to read:\n${list(target.prepared)}`] : []),
    ...(target.leftOut.length > 0 ? [`Changed files that the diff leaves out, because they are generated or lockfiles:\n${list(target.leftOut)}`] : []),
    `\`\`\`diff\n${target.diff}\`\`\``,
    extra,
  ].join("\n\n");
}

const quoted = (text: string) => text.split("\n").map((line) => `> ${line}`).join("\n");

/** Asks one model for claims about the change. */
export async function investigate(agent: Agent, target: Target, model: string): Promise<Claim[]> {
  const request = { prompt: await prompt("investigate", target), schema: CLAIMS_SCHEMA, cwd: target.worktree, model };
  return (await agent(request)).output.claims as Claim[];
}

/** Asks one model to review the change and to rate each claim itself, for a review that has no verifier. */
export async function rate(agent: Agent, target: Target, model: string): Promise<Claim[]> {
  const request = { prompt: await prompt("review", target), schema: RATED_CLAIMS_SCHEMA, cwd: target.worktree, model };
  return ((await agent(request)).output.claims as Claim[]).map((claim) => ({ ...claim, by: model }));
}

/**
 * Keeps the claims whose every quote is in the cited file, and numbers them.
 *
 * Models miscount lines, so a quote is looked up by its text and the line is
 * corrected to where the text is.
 */
export async function pool(target: Target, claims: Claim[]): Promise<{ pooled: PooledClaim[]; dropped: DroppedClaim[] }> {
  const pooled: PooledClaim[] = [];
  const dropped: DroppedClaim[] = [];
  for (const claim of claims) {
    try {
      const evidence = await Promise.all(claim.evidence.map((item) => locate(target.worktree, item)));
      pooled.push({ ...claim, evidence, id: `C${pooled.length + 1}` });
    } catch (error) {
      if (!(error instanceof MissingEvidence)) throw error;
      dropped.push({ ...claim, problem: error.message });
    }
  }
  return { pooled, dropped };
}

class MissingEvidence extends Error {}

async function locate(worktree: string, evidence: Evidence): Promise<Evidence> {
  const path = resolve(worktree, evidence.file);
  const content = path.startsWith(worktree + sep) ? await readFile(path, "utf8").catch(() => undefined) : undefined;
  if (content === undefined) throw new MissingEvidence(`${evidence.file} is not a file in the repository`);

  // Blank lines and indentation are ignored on both sides, since models rarely copy them faithfully.
  const wanted = evidence.quote.split("\n").map((line) => line.trim()).filter(Boolean);
  const lines = content
    .split("\n")
    .map((line, index) => ({ text: line.trim(), number: index + 1 }))
    .filter((line) => line.text);
  const matches = lines.filter((_, start) => wanted.every((line, offset) => lines[start + offset]?.text.includes(line)));
  if (wanted.length === 0 || matches.length === 0) throw new MissingEvidence(`quote not found in ${evidence.file}`);

  const nearest = matches.reduce((best, line) =>
    Math.abs(line.number - evidence.line) < Math.abs(best.number - evidence.line) ? line : best,
  );
  return { ...evidence, line: nearest.number };
}

/** Asks one model for a verdict on every pooled claim. */
export async function verify(agent: Agent, target: Target, claims: PooledClaim[], model: string): Promise<Decision[]> {
  const request = {
    prompt: await prompt("verify", target, `## Claims\n\n\`\`\`json\n${JSON.stringify(claims, null, 2)}\n\`\`\``),
    schema: DECISIONS_SCHEMA,
    cwd: target.worktree,
    model,
  };
  return (await agent(request)).output.verdicts as Decision[];
}

/**
 * Turns the reviewers' own ratings into verdicts.
 *
 * Claims that different reviewers anchor in one file, within `near` lines of
 * each other, count as one finding. It blocks when any of them does.
 */
export function merge(claims: PooledClaim[], near = 3): Decision[] {
  const anchor = (claim: PooledClaim) => claim.evidence[0]!;
  const blocking = (claim: PooledClaim) => claim.severity === "blocking";
  const groups: { lead: PooledClaim; rest: PooledClaim[] }[] = [];
  // Blocking claims are placed first, so the most severe claim leads its group and advice never decides how blockers group.
  for (const claim of [...claims.filter(blocking), ...claims.filter((claim) => !blocking(claim))]) {
    const distance = (group: { lead: PooledClaim }) => Math.abs(anchor(group.lead).line - anchor(claim).line);
    const [nearest] = groups
      .filter((group) => anchor(group.lead).file === anchor(claim).file && distance(group) <= near)
      .filter((group) => [group.lead, ...group.rest].every((member) => member.by !== claim.by))
      .sort((a, b) => distance(a) - distance(b));
    if (nearest) nearest.rest.push(claim);
    else groups.push({ lead: claim, rest: [] });
  }
  const rated = (claim: PooledClaim) => `Rated ${claim.severity} by ${claim.by}.`;
  return groups.flatMap(({ lead, rest }): Decision[] => [
    { claim: lead.id, verdict: blocking(lead) ? "block" : "advise", duplicate_of: "", reason: rated(lead) },
    ...rest.map((member): Decision => ({ claim: member.id, verdict: "duplicate", duplicate_of: lead.id, reason: `${rated(member)} Anchored at the same place as ${lead.id}.` })),
  ]);
}

/**
 * Asks one model which of the reviewers' findings are not worth the author's time, and rejects those.
 *
 * The validator sees neither who raised a finding nor how it was rated. It can only drop: a finding
 * it keeps, or does not mention, stands as its reviewer rated it.
 */
export async function validate(agent: Agent, target: Target, claims: PooledClaim[], decisions: Decision[], model: string): Promise<Decision[]> {
  const standing = new Set(decisions.filter((decision) => decision.verdict !== "duplicate").map((decision) => decision.claim));
  const findings = claims.filter((claim) => standing.has(claim.id)).map(({ id, title, evidence, trigger, consequence }) => ({ id, title, evidence, trigger, consequence }));
  const request = {
    prompt: await prompt("validate", target, `## Findings\n\n\`\`\`json\n${JSON.stringify(findings, null, 2)}\n\`\`\``),
    schema: VALIDATION_SCHEMA,
    cwd: target.worktree,
    model,
  };
  const verdicts = (await agent(request)).output.verdicts as { claim: string; keep: boolean; reason: string }[];
  const dropped = new Map(verdicts.filter((verdict) => !verdict.keep).map((verdict) => [verdict.claim, verdict.reason]));
  return decisions.map((decision) => {
    const reason = dropped.get(decision.claim);
    return reason === undefined || !standing.has(decision.claim) ? decision : { ...decision, verdict: "reject", reason: `${reason} ${decision.reason}` };
  });
}

/** Attaches each claim's verdict and decides whether the review is complete. */
export function reconcile(target: Target, pooled: PooledClaim[], dropped: DroppedClaim[], decisions: Decision[], failures: string[] = []): Review {
  const decided = new Map(decisions.map((decision) => [decision.claim, decision]));
  const claims = pooled.map((claim): JudgedClaim => {
    const decision = decided.get(claim.id);
    if (!decision) return { ...claim, verdict: "unverified", reason: "The verifier returned no verdict for this claim." };
    if (decision.verdict !== "duplicate") return { ...claim, verdict: decision.verdict, reason: decision.reason };

    // A duplicate has to point at a claim that carries a verdict of its own.
    const original = decided.get(decision.duplicate_of);
    if (!original || original.verdict === "duplicate" || original.claim === claim.id) {
      return { ...claim, verdict: "unverified", reason: `Marked a duplicate of ${decision.duplicate_of || "nothing"}, which is not a judged claim.` };
    }
    return { ...claim, verdict: "duplicate", duplicate_of: original.claim, reason: decision.reason };
  });
  const complete = failures.length === 0 && claims.every((claim) => claim.verdict !== "unverified" && claim.verdict !== "hold");
  return { base: target.base, head: target.head, complete, claims, dropped, failures };
}
