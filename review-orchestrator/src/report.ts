/** Render a review as Markdown for a person or an agent to read. */

import type { JudgedClaim, Review, Verdict } from "./review.ts";

export function render(review: Review, report: Verdict[]): string {
  const withVerdict = (verdict: JudgedClaim["verdict"]) => review.claims.filter((claim) => claim.verdict === verdict);
  const findings = report.flatMap(withVerdict);
  const unresolved = [...withVerdict("hold"), ...withVerdict("unverified")];

  const lines = [
    `# Review of ${review.head.slice(0, 12)}`,
    `Base ${review.base.slice(0, 12)}. ${summary(review, findings.length)}`,
  ];
  if (review.failures.length > 0) {
    lines.push(`Part of this review is missing, because a model failed:\n\n${review.failures.map((failure) => `- ${failure}`).join("\n")}`);
  }
  for (const claim of findings) lines.push(section(claim, review));
  if (unresolved.length > 0) {
    lines.push("## Unresolved", "These claims were neither confirmed nor refuted, so this review is incomplete.");
    for (const claim of unresolved) lines.push(section(claim, review));
  }
  return `${lines.join("\n\n")}\n`;
}

function summary(review: Review, findings: number): string {
  const count = (verdict: JudgedClaim["verdict"]) => review.claims.filter((claim) => claim.verdict === verdict).length;
  const status = review.complete ? "Complete" : "Incomplete";
  return (
    `${status}: ${findings} ${findings === 1 ? "finding" : "findings"} from ${review.claims.length + review.dropped.length} claims. ` +
    `${count("reject")} rejected, ${count("duplicate")} duplicate, ${review.dropped.length} dropped for evidence that was not found.`
  );
}

function section(claim: JudgedClaim, review: Review): string {
  const duplicates = review.claims.filter((other) => other.duplicate_of === claim.id).map((other) => other.id);
  return [
    `## ${claim.id} · ${claim.verdict} · ${claim.title}`,
    ...claim.evidence.map((item) => `\`${item.file}:${item.line}\`\n\n${quote(item.quote)}`),
    `**Trigger.** ${claim.trigger}`,
    `**Consequence.** ${claim.consequence}`,
    `**Verifier.** ${claim.reason}`,
    ...(duplicates.length > 0 ? [`Also reported as ${duplicates.join(", ")}.`] : []),
  ].join("\n\n");
}

function quote(text: string): string {
  return text
    .split("\n")
    .map((line) => `    ${line}`)
    .join("\n");
}
