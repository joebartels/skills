// The stages that need no model: pooling, merging and rendering.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import { render } from "../src/report.ts";
import { type Claim, merge, pool, type PooledClaim } from "../src/review.ts";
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
  return { title, evidence, trigger: "a discounted item", consequence: "the customer is overcharged", severity: "blocking", by: "fake/reviewer" };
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

function rated(id: string, line: number, severity: Claim["severity"], by: string, file = "src/total.js"): PooledClaim {
  return { title: `Claim ${id}`, evidence: [{ file, line, quote: "sum += item.price * item.quantity;" }], trigger: "a discounted item", consequence: "the customer is overcharged", severity, by, id };
}

test("merge takes what two reviewers anchor at one place as one finding, which blocks when either does", () => {
  const judged = merge([rated("C1", 4, "advice", "fake/a"), rated("C2", 6, "blocking", "fake/b")]);

  assert.deepEqual(judged.map((claim) => [claim.id, claim.verdict, claim.duplicate_of]), [["C1", "duplicate", "C2"], ["C2", "block", undefined]]);
  assert.equal(judged[1]!.reason, "Rated blocking by fake/b.");
});

test("merge keeps apart claims of one reviewer, claims in other files and claims more than three lines away", () => {
  const judged = merge([
    rated("C1", 4, "advice", "fake/a"),
    rated("C2", 5, "advice", "fake/a"),
    rated("C3", 4, "blocking", "fake/b", "src/tax.js"),
    rated("C4", 9, "advice", "fake/b"),
  ]);

  assert.deepEqual(judged.map((claim) => claim.verdict), ["advise", "advise", "block", "advise"]);
});

test("the report shows findings with their evidence, and counts the rest", () => {
  const claims = merge([rated("C1", 4, "blocking", "fake/a"), rated("C2", 4, "advice", "fake/b"), rated("C3", 1, "advice", "fake/b")]);
  const review = { base: target.base, head: target.head, complete: false, claims, dropped: [], failures: ["review fake/c: timed out"] };

  const report = render(review, ["block"]);

  assert.match(report, /Incomplete: 1 finding from 3 claims\. 0 rejected, 1 duplicate, 0 dropped/);
  assert.match(report, /Part of this review is missing, because a model failed:\n\n- review fake\/c: timed out/);
  assert.match(report, /## C1 · block · Claim C1\n\n`src\/total\.js:4`/);
  assert.match(report, /Also reported as C2\./);
  assert.doesNotMatch(report, /Claim C3/);
});
