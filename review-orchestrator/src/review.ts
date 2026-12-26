/**
 * The stages of a review.
 *
 * Models propose claims and judge them. Everything with an exact answer is
 * code: whether a quote exists, whether every claim got a verdict, and what
 * the verdicts add up to.
 */

import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";

import { type Agent, type JsonObject, OpencodeError } from "./opencode.ts";
import type { Target } from "./target.ts";

export interface Evidence {
  /** Path relative to the repository root. */
  file: string;
  /** Line of the quote's first line at the head commit. */
  line: number;
  quote: string;
}

/** What an investigator reports. */
export interface Claim {
  title: string;
  evidence: Evidence[];
  trigger: string;
  consequence: string;
  contrary_evidence: string;
  uncertainty: string;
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

/** What the verifier returns for one claim. */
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

const CLAIMS_SCHEMA: JsonObject = {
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
          contrary_evidence: text,
          uncertainty: text,
        },
        required: ["title", "evidence", "trigger", "consequence", "contrary_evidence", "uncertainty"],
        additionalProperties: false,
      },
    },
  },
  required: ["claims"],
  additionalProperties: false,
};

const DECISION_SCHEMA: JsonObject = {
  type: "object",
  properties: { verdict: { type: "string", enum: VERDICTS }, duplicate_of: text, reason: text },
  required: ["verdict", "duplicate_of", "reason"],
  additionalProperties: false,
};

/** How many claims are verified at the same time. */
const VERIFIERS = 4;

async function prompt(name: string, target: Target, extra = ""): Promise<string> {
  const instructions = await readFile(new URL(`../prompts/${name}.md`, import.meta.url), "utf8");
  const list = (files: string[]) => files.map((file) => `- ${file}`).join("\n");
  return [
    instructions,
    "## Change under review",
    `Base commit: ${target.base}\nHead commit: ${target.head}`,
    ...(target.intent ? [`What the author says it does:\n\n${quoted(target.intent)}`] : []),
    `Changed files:\n${list(target.files.filter((file) => !target.leftOut.includes(file)))}`,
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

/**
 * Asks the verifier for a verdict on every claim, one claim per call.
 *
 * Judged together, each claim gets a few seconds and its verdict shifts with
 * the claims beside it. A call that fails leaves its claim without a verdict
 * and is named in `failures`.
 */
export async function verify(agent: Agent, target: Target, claims: PooledClaim[], model: string): Promise<{ decisions: Decision[]; failures: string[] }> {
  const decisions: Decision[] = [];
  const failures: string[] = [];
  const judge = async (claim: PooledClaim, index: number) => {
    // Only an earlier claim can be the original of a duplicate, so two claims cannot point at each other.
    const earlier = claims.slice(0, index).map((other) => `- ${other.id}, ${other.evidence[0]!.file}:${other.evidence[0]!.line}: ${other.title}`);
    const extra = [`## Claim to judge\n\n\`\`\`json\n${JSON.stringify(claim, null, 2)}\n\`\`\``, ...(earlier.length > 0 ? [`## Earlier claims\n\n${earlier.join("\n")}`] : [])];
    try {
      const { output } = await agent({ prompt: await prompt("verify", target, extra.join("\n\n")), schema: DECISION_SCHEMA, cwd: target.worktree, model });
      decisions.push({ claim: claim.id, ...(output as Omit<Decision, "claim">) });
    } catch (error) {
      if (!(error instanceof OpencodeError)) throw error;
      failures.push(`verify ${claim.id}: ${error.message}`);
    }
  };
  const waiting = claims.map((claim, index) => () => judge(claim, index));
  const worker = async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) await next();
  };
  await Promise.all(Array.from({ length: VERIFIERS }, worker));
  return { decisions, failures };
}

/** Attaches each claim's verdict and decides whether the review is complete. */
export function reconcile(target: Target, pooled: PooledClaim[], dropped: DroppedClaim[], decisions: Decision[], failures: string[] = []): Review {
  const decided = new Map(decisions.map((decision) => [decision.claim, decision]));
  const claims = pooled.map((claim): JudgedClaim => {
    const decision = decided.get(claim.id);
    if (!decision) return { ...claim, verdict: "unverified", reason: "The verifier returned no verdict for this claim." };
    if (decision.verdict !== "duplicate") return { ...claim, verdict: decision.verdict, reason: decision.reason };

    // A duplicate has to lead to a claim that carries a verdict of its own, directly or through other duplicates.
    const seen = new Set([claim.id]);
    let original = decided.get(decision.duplicate_of);
    while (original?.verdict === "duplicate" && !seen.has(original.claim)) {
      seen.add(original.claim);
      original = decided.get(original.duplicate_of);
    }
    if (!original || original.verdict === "duplicate") {
      return { ...claim, verdict: "unverified", reason: `Marked a duplicate of ${decision.duplicate_of || "nothing"}, which is not a judged claim.` };
    }
    return { ...claim, verdict: "duplicate", duplicate_of: original.claim, reason: decision.reason };
  });
  const complete = failures.length === 0 && claims.every((claim) => claim.verdict !== "unverified" && claim.verdict !== "hold");
  return { base: target.base, head: target.head, complete, claims, dropped, failures };
}
