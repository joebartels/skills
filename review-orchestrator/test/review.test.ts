// The stages that need no model: pooling, merging, reconciling and rendering.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import { render } from "../src/report.ts";
import { type Claim, type Decision, merge, pool, type PooledClaim, reconcile } from "../src/review.ts";
import type { Target } from "../src/target.ts";

const SOURCE = `export function total(items) {
  let sum = 0;
  for (const item of items) {
    sum += item.price * item.quantity;
  }
  return sum;
}
`;

let target: Target;

beforeEach(async () => {
  const worktree = await mkdtemp(join(tmpdir(), "review-orchestrator-test-"));
  await mkdir(join(worktree, "src"));
  await writeFile(join(worktree, "src", "total.js"), SOURCE);
  target = { base: "b".repeat(40), head: "a".repeat(40), intent: "", files: ["src/total.js"], leftOut: [], diff: "", worktree, prepared: [] };
});

afterEach(() => rm(target.worktree, { recursive: true, force: true }));

function claim(evidence: Claim["evidence"], title = "Totals ignore discounts"): Claim {
  return { title, evidence, trigger: "a discounted item", consequence: "the customer is overcharged", contrary_evidence: "none", uncertainty: "none" };
}

function pooledClaims(count: number): PooledClaim[] {
  return Array.from({ length: count }, (_, index) => ({
    ...claim([{ file: "src/total.js", line: 4, quote: "sum += item.price * item.quantity;" }], `Claim ${index + 1}`),
    id: `C${index + 1}`,
  }));
}

function decision(claim: string, verdict: Decision["verdict"], duplicate_of = ""): Decision {
  return { claim, verdict, duplicate_of, reason: `because ${verdict}` };
}

test("pool keeps a claim whose quote is in the file and corrects its line", async () => {
  const quoted = claim([{ file: "src/total.js", line: 40, quote: "    sum += item.price * item.quantity;\n\n}" }]);

  const { pooled, dropped } = await pool(target, [quoted]);

  assert.deepEqual(dropped, []);
  assert.equal(pooled[0]!.id, "C1");
  assert.equal(pooled[0]!.evidence[0]!.line, 4);
});

test("pool drops a claim when any of its quotes is not in the file", async () => {
  const invented = claim([
    { file: "src/total.js", line: 2, quote: "let sum = 0;" },
    { file: "src/total.js", line: 4, quote: "sum -= item.discount;" },
  ]);

  const { pooled, dropped } = await pool(target, [invented]);

  assert.deepEqual(pooled, []);
  assert.equal(dropped[0]!.problem, "quote not found in src/total.js");
});

test("pool drops a claim that cites a path outside the repository", async () => {
  await writeFile(join(target.worktree, "..", "outside.txt"), "let sum = 0;");
  const outside = claim([{ file: "../outside.txt", line: 1, quote: "let sum = 0;" }]);

  const { dropped } = await pool(target, [outside]);

  assert.equal(dropped[0]!.problem, "../outside.txt is not a file in the repository");
  await rm(join(target.worktree, "..", "outside.txt"));
});

test("a review is complete when every claim has a verdict", () => {
  const review = reconcile(target, pooledClaims(3), [], [decision("C1", "block"), decision("C2", "reject"), decision("C3", "duplicate", "C1")]);

  assert.equal(review.complete, true);
  assert.deepEqual(review.claims.map((judged) => judged.verdict), ["block", "reject", "duplicate"]);
  assert.equal(review.claims[2]!.duplicate_of, "C1");
});

function rated(id: string, line: number, severity: Claim["severity"], by: string, file = "src/total.js"): PooledClaim {
  return { title: id, evidence: [{ file, line, quote: "" }], trigger: "", consequence: "", severity, by, id };
}

test("merge takes what two reviewers anchor at one place as one finding, which blocks when either does", () => {
  const claims = [rated("C1", 4, "advice", "fake/a"), rated("C2", 6, "blocking", "fake/b")];

  const review = reconcile(target, claims, [], merge(claims));

  assert.equal(review.complete, true);
  assert.deepEqual(review.claims.map((judged) => [judged.verdict, judged.duplicate_of]), [["duplicate", "C2"], ["block", undefined]]);
  assert.equal(review.claims[1]!.reason, "Rated blocking by fake/b.");
});

test("merge keeps apart claims of one reviewer, claims in other files and claims more than three lines away", () => {
  const claims = [
    rated("C1", 4, "advice", "fake/a"),
    rated("C2", 5, "advice", "fake/a"),
    rated("C3", 4, "blocking", "fake/b", "src/tax.js"),
    rated("C4", 9, "advice", "fake/b"),
  ];

  const verdicts = Object.fromEntries(merge(claims).map((decision) => [decision.claim, decision.verdict]));

  assert.deepEqual(verdicts, { C1: "advise", C2: "advise", C3: "block", C4: "advise" });
});

test("a review is incomplete when the verifier skips a claim", () => {
  const review = reconcile(target, pooledClaims(2), [], [decision("C1", "reject")]);

  assert.equal(review.complete, false);
  assert.equal(review.claims[1]!.verdict, "unverified");
});

test("a review is incomplete while a claim is held", () => {
  const review = reconcile(target, pooledClaims(1), [], [decision("C1", "hold")]);

  assert.equal(review.complete, false);
});

test("a duplicate of a claim that was not judged is left unverified", () => {
  const decisions = [decision("C1", "duplicate", "C2"), decision("C2", "duplicate", "C1"), decision("C3", "duplicate", "C9")];

  const review = reconcile(target, pooledClaims(3), [], decisions);

  assert.deepEqual(review.claims.map((judged) => judged.verdict), ["unverified", "unverified", "unverified"]);
});

test("the report shows findings with their evidence, then what is unresolved", () => {
  const decisions = [decision("C1", "block"), decision("C2", "duplicate", "C1"), decision("C3", "reject"), decision("C4", "hold")];
  const review = reconcile(target, pooledClaims(4), [], decisions);

  const report = render(review, ["block", "advise"]);

  assert.match(report, /Incomplete: 1 finding from 4 claims\. 1 rejected, 1 duplicate, 0 dropped/);
  assert.match(report, /## C1 · block · Claim 1\n\n`src\/total\.js:4`/);
  assert.match(report, /Also reported as C2\./);
  assert.match(report, /## Unresolved[^]*## C4 · hold · Claim 4/);
  assert.doesNotMatch(report, /Claim 3/);
});
