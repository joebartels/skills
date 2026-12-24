---
name: go-code-quality-and-idioms
description: Review and grade code quality and Go idioms in a defined Go changeset or code area across libraries, CLIs, and services. Use for readability, naming, error handling, documentation, value semantics, or version-aware language and standard-library choices; not for a general architecture, testing, security, or performance audit.
metadata:
  review-contract: "5"
---

# Go Code Quality and Idioms Review

Review the specified Go code for clarity, appropriate local idioms, and ease of maintenance. Give one code-quality grade based on observed consequences, not a count of style rules. Review only; do not edit code unless asked.

## Shared review contract

- Use this skill independently; other topic names identify related expertise, not prerequisites. Grade consequences within this skill's review questions even when another topic also applies. Mention confirmed issues wholly outside this topic separately as ungraded related findings; do not silently discard them or perform an unrelated audit.
- For a changeset, record the base/head revisions or supplied diff and grade introduced or worsened issues. Unchanged code is context unless the change newly exposes its defect. For a code-area review, grade existing issues in that named area. State the interpretation when the target is ambiguous.
- Follow the shared [source review sequence](../go-quality-report/references/source-review.md) within this topic; record coverage and limits. An omitted file in a partial excerpt is not a missing implementation. Distinguish supplied facts, inspected code, executed checks, and assumptions; never invent paths, line numbers, measurements, or command results. Use symbols or quoted snippets when files are unavailable.
- In a combined review, give a shared root cause one finding ID and a primary remediation owner; other topics cross-reference it. Keep each topic's grade faithful to its own assessed consequences, as in solo use. Do not add topic counts into a total: deduplicate shared IDs first. A production defect and a test gap are separate only when they need independent corrections.
- Review checks must preserve source and configuration. Run reproductions or commands that may alter module files, generated files, or build outputs in a disposable copy when needed. Respect the project's build mode and side-effect constraints; report blocked checks as limits.

## Establish the review boundary

1. Identify the exact diff or code area and inspect enough callers, types, tests, and nearby conventions to understand it. Distinguish newly introduced issues from existing constraints. Do not grade unrelated debt.
2. Check `go.mod`, relevant `go.work` context, and file build constraints before judging a language feature or old idiom. The installed toolchain does not by itself determine a file's effective language version. If version-sensitive advice matters and that context is unavailable, qualify the finding rather than assume the newest semantics.
3. Determine whether code is generated. Review its generator or source of truth when available; do not request hand edits to generated output. Apply the same quality standard to libraries, CLIs, and services, scaled to their actual users and contracts.
4. Trace suspected clarity or idiom problems at their use sites. Explain the existing reading or change burden and how the correction reduces it while preserving behavior. Identify verified strengths as specifically as defects.

Read [Idiom decisions](references/idiom-decisions.md) when a finding depends on error exposure, nil versus empty values, receivers, comments, testing idioms, concurrency, or newer Go features. It supplies context-sensitive distinctions and links to primary Go guidance.

## Review questions

| Area | What to establish |
| --- | --- |
| Error flow | Are returned errors checked or deliberately handled? Is context useful without redundant wrapping or duplicate logs? Does `%w` expose a cause callers should be allowed to depend on? Does an ignored cleanup or deferred error affect the result? |
| Readability | Can a reader follow the normal path and state changes? Do guard clauses reduce real nesting? Are helpers, abstractions, generics, and comments earning their complexity? Are shadowed variables or implicit side effects hiding behavior? |
| Names and documentation | Are names clear at their use sites, with scope-appropriate length and consistent initialisms? Does exported documentation state the contract where users need it? Is apparent package stutter actually redundant in client code? |
| Values and methods | Do nil, empty, and zero values preserve the intended observable contract? Do receiver choices preserve mutation and method-set behavior? Are copy-sensitive values such as mutexes copied? |
| Version-aware idioms | Would a supported standard-library or language feature make this code materially clearer? Is that feature available under the file's effective Go version? Avoid modernization churn that changes semantics or merely swaps syntax. |
| Mechanical evidence | If files are available, use `gofmt -d` and relevant `go vet` or build output when useful. A tool diagnostic is evidence to investigate, not an automatic grade. Do not run mutating formatters or `go fix` during a review; `go fix -diff` can preview suggestions on supported toolchains. |

Code Quality grades local clarity, repeated implementation, error flow, value semantics and version-appropriate idioms, including language-semantics bugs in standalone use. Unnecessary API or dependency plumbing belongs to Architecture; restating that boundary cost as reader friction does not establish a local finding. Grade additional local effects only with use-site evidence beyond the boundary itself. Correctness also assesses observable breakage; Testing owns assertion strategy, Security exploitability, and Performance measured cost. Optional stylistic preferences are ungraded.

## Grade code quality

Classify by the supported local consequence: minor for a misleading local choice that demonstrably hinders an ordinary task; moderate for a concrete bug mechanism in the data/control flow or substantial ordinary maintenance cost; major for broken important behavior; critical for severe systemic failure. Optional style preferences are ungraded. A merge recommendation, if requested, is separate from the grade.

Apply the first matching row from the top. These anchors match the other Go review skills; explain any severity judgment that depends on context.

### Apply the anchors consistently

Count only causes worth addressing on their own merits. Show a credible trigger, affected caller or maintenance task, concrete cost and smallest proportionate response. Check how a reproducer’s preconditions arise in practice. Keep incidental cleanup, unsupported edge cases and speculative hardening out of the grade and work list.

Severity follows the demonstrated consequence. An important supported-contract failure is normally major even with a one-line fix. Keep unproven claims ungraded instead of treating uncertainty as minor. Minor still requires a worthwhile correction. Small repeated edits alone do not qualify. Moderate maintenance cost requires a concrete failure mechanism or substantial coordination or reimplementation. Preserve rare, serious risks on supported paths. Systemic major requires distinct important workflows and critical requires severe, broad or irreversible impact.

Merge symptoms resolved by one correction. Judge each topic's consequence independently. Strengths cannot offset defects. Credit simple designs that remove failure modes or localize change. For topic A+, show exceptional fit to a meaningful requirement through a verified outcome or exercised change. A simple solution can qualify without extra safeguards.

Use Not applicable for irrelevant topics and Insufficient evidence for missing material evidence. Keep confirmed findings visible with coverage limits. A/A+ requires complete material coverage and a verified relevant strength.

| Grade | Anchor |
| --- | --- |
| F | At least one critical issue. |
| C- | Two or more independent major issues, or one major plus two or more moderate issues, or one systemic major issue. |
| C | One contained major issue, with at most one moderate issue. |
| C+ | No major or critical issue; two or more independent moderate issues. |
| B- | No major or critical issue; one moderate issue plus two or more minor issues. |
| B | No major or critical issue; one moderate issue with at most one minor issue. |
| B+ | No moderate or worse issue; two or more minor issues. |
| A- | Exactly one minor issue and no moderate or worse issue. |
| A+ | Meets A with exceptional, verified design or verification evidence for this topic. |
| A | No actionable issue; at least one relevant strength is verified and material applicable risks are assessed. |

If the target contains no assessable Go code or idiom decision, return **Not applicable**. If it is relevant but essential code or version context is unavailable after reasonable inspection and would change the judgment, return **Insufficient evidence**. Explain what is missing and what would permit grading. Do not use either state to avoid a supportable judgment from the available code.

## Report

Create a review record using the shared [record contract](../go-quality-report/references/review-record.md), then run its renderer. Reconcile candidate evidence and causes before assigning topic severity; record missing material evidence as unresolved. Use the rendered report for the saved artifact and final response unless the user requests another format. The shared helper is bundled with this plugin; other topic audits are not prerequisites.
