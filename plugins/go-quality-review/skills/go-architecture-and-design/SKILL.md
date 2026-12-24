---
name: go-architecture-and-design
description: Review a defined Go changeset or code area for architecture and design quality across libraries, CLIs, and services. Use when asked to grade package boundaries, APIs, dependencies, interfaces, composition, or lifecycle design; not for a general Go style or performance review.
metadata:
  review-contract: "5"
---

# Go Architecture and Design Review

Review the specified code as a design that other code and people must use and change. Give one architecture grade, grounded in observed behavior and repository context. Review only; do not edit code unless asked.

## Shared review contract

- Use this skill independently; other topic names identify related expertise, not prerequisites. Grade consequences within this skill's review questions even when another topic also applies. Mention confirmed issues wholly outside this topic separately as ungraded related findings; do not silently discard them or perform an unrelated audit.
- For a changeset, record the base/head revisions or supplied diff and grade introduced or worsened issues. Unchanged code is context unless the change newly exposes its defect. For a code-area review, grade existing issues in that named area. State the interpretation when the target is ambiguous.
- Follow the shared [source review sequence](../go-quality-report/references/source-review.md) within this topic; record coverage and limits. An omitted file in a partial excerpt is not a missing implementation. Distinguish supplied facts, inspected code, executed checks, and assumptions; never invent paths, line numbers, measurements, or command results. Use symbols or quoted snippets when files are unavailable.
- In a combined review, give a shared root cause one finding ID and a primary remediation owner; other topics cross-reference it. Keep each topic's grade faithful to its own assessed consequences, as in solo use. Do not add topic counts into a total: deduplicate shared IDs first. A production defect and a test gap are separate only when they need independent corrections.
- Review checks must preserve source and configuration. Run reproductions or commands that may alter module files, generated files, or build outputs in a disposable copy when needed. Respect the project's build mode and side-effect constraints; report blocked checks as limits.

## Establish the review boundary

1. Identify the exact changeset or code area. Read affected callers, implementations, tests, module version, and repository conventions as needed to understand it. If the target is unclear, state the interpretation used. Do not treat unrelated existing debt as introduced by the change.
2. Identify whether the code is a library, CLI, service, or a mix; distinguish public contracts from internal implementation. Judge the cost of a design choice against its actual users and expected evolution, not an assumed application template.
3. Check the applicable design questions below. Follow a value across boundaries when necessary: who owns it, which package depends on which, how errors and cancellation travel, and who shuts down acquired resources or work.
4. Trace representative supported features through their operations, state and invariant owners. Identify rules or sequencing callers must reconstruct, then compare ordinary changes and a simpler alternative preserving required responsibilities. Assess positive fit as well as costs; do not invent HTTP status, durability, or transaction requirements.

For nuanced examples and handbook corrections, read [Design decisions](references/design-decisions.md) when judging operation/state fit, layering, interfaces, context, error translation, or background work. Do not load it for an unrelated, straightforward change.

## Design questions

| Area | What to establish |
| --- | --- |
| Package and API boundaries | Do packages have coherent responsibilities and dependencies? Are exported types, names, and behaviors usable without importing unrelated implementation details? Does the API shape fit its intended consumers? |
| Data and protocol boundaries | When persistence or transport models differ from business concepts, is translation owned at a clear boundary? Is there demonstrated coupling or duplicated mapping, rather than merely a struct tag or direct handler call? |
| Operations, state and abstraction | Can supported features use the available operations and state representations without reconstructing shared rules or internal sequencing? Do interfaces, functions and types serve actual consumers or protocols? Assess total caller and implementation cost, not conformity to a pattern. |
| Dependencies and composition | Are important runtime dependencies visible and replaceable where needed? Is construction as simple as the invariants allow? Can users tell who configures, starts, and closes a dependency? |
| Cross-boundary behavior | Can callers observe meaningful errors and cancellation without depending on accidental implementation details? Check whether raw infrastructure errors cross a public protocol boundary. Is the success contract truthful when work continues asynchronously? |
| Simplicity and fit | Does each package, layer, DTO, option, and background task solve a present problem? Could fewer boundaries express the same design more clearly? |

Architecture grades package/API boundaries, dependencies and ownership. Unnecessary API inputs belong here when their redundancy is established. Repeated local implementation under one owner belongs to Code Quality & Go Idioms; calling the same edit cost a duplicated responsibility does not make it architectural. Grade an additional architectural consequence only when a consumer or ownership boundary imposes a distinct cost. Module resolution belongs primarily to Dependencies & Reproducibility; observable breakage to Correctness & Compatibility. Assess demonstrated boundary defects in standalone use too.

## Grade the architecture

Classify by the supported design consequence: minor for localized avoidable complexity; moderate for a concrete failure mechanism or substantial ordinary maintenance cost at a dependency or ownership boundary; major for an important supported API, ownership or lifecycle contract failure; critical for severe systemic failure. A merge recommendation, if requested, is separate from the grade.

Apply the first matching row from the top. These are grade anchors, not points awarded for following a checklist. Context can raise or lower a finding's severity, but explain the evidence for that choice.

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

If no architecture decision is implicated, return **Not applicable**. If the area is relevant but essential code, contract, or runtime context is unavailable after reasonable inspection, return **Insufficient evidence**. Explain the missing evidence and what would permit grading. Do not use either state to avoid making a supportable judgment.

## Report

Create a review record using the shared [record contract](../go-quality-report/references/review-record.md), then run its renderer. Reconcile candidate evidence and causes before assigning topic severity; record missing material evidence as unresolved. Use the rendered report for the saved artifact and final response unless the user requests another format. The shared helper is bundled with this plugin; other topic audits are not prerequisites.
