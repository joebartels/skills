---
name: go-deployment-and-operations
description: Review and grade deployment and operations for a defined Go changeset or code area across libraries, CLIs, and services. Use for build and release artifacts, containers, CI gates, runtime configuration, probes, shutdown, resource limits, rollout, or rollback; not for a general Go security, observability, or performance audit.
metadata:
  review-contract: "5"
---

# Go Deployment and Operations Review

Review whether the changed Go code and delivery configuration can be built, released, started, operated, and stopped reliably in its intended environment. Give one grade for this topic, based on the actual artifact and deployment path. Review only; do not edit code or trigger a release or deployment unless asked. A targeted local build or check may provide review evidence when feasible.

## Shared review contract

- Use this skill independently; other topic names identify related expertise, not prerequisites. Grade consequences within this skill's review questions even when another topic also applies. Mention confirmed issues wholly outside this topic separately as ungraded related findings; do not silently discard them or perform an unrelated audit.
- For a changeset, record the base/head revisions or supplied diff and grade introduced or worsened issues. Unchanged code is context unless the change newly exposes its defect. For a code-area review, grade existing issues in that named area. State the interpretation when the target is ambiguous.
- Follow the shared [source review sequence](../go-quality-report/references/source-review.md) within this topic; record coverage and limits. An omitted file in a partial excerpt is not a missing implementation. Distinguish supplied facts, inspected code, executed checks, and assumptions; never invent paths, line numbers, measurements, or command results. Use symbols or quoted snippets when files are unavailable.
- In a combined review, give a shared root cause one finding ID and a primary remediation owner; other topics cross-reference it. Keep each topic's grade faithful to its own assessed consequences, as in solo use. Do not add topic counts into a total: deduplicate shared IDs first. A production defect and a test gap are separate only when they need independent corrections.
- Review checks must preserve source and configuration. Run reproductions or commands that may alter module files, generated files, or build outputs in a disposable copy when needed. Respect the project's build mode and side-effect constraints; report blocked checks as limits.

## Establish the review boundary

1. Identify the exact diff or code area and what it produces: a library module, CLI binary, batch job, service, container image, or several of these. Inspect the relevant `go.mod`/`go.work`, build constraints, Dockerfile, CI workflow, packaging, runtime configuration, deployment manifests, and release instructions only as needed. Distinguish introduced issues from relevant existing constraints; do not grade unrelated infrastructure debt.
2. Trace the artifact from source to runtime: which toolchain and build settings are used, what files and credentials enter the build, which artifact is deployed, what configuration it receives, how traffic or work reaches it, and how it terminates. A library may have release and compatibility questions but no container or health probe. A CLI may have cross-platform packaging and exit behavior but no rollout.
3. Check version- and platform-sensitive advice against the module's minimum Go version, the selected build toolchain, target `GOOS`/`GOARCH`, cgo and native dependencies, and the deployed runtime. A `go` directive alone does not prove which compiler CI used. Consult current primary documentation when a release, image, orchestrator, or tool behavior matters.
4. Report distinct, supported consequences. A missing preferred tool, small image, pinned digest, scanner, or Kubernetes feature is not a finding by itself. Verify that an existing platform or workflow does not already supply the control. Treat absent manifests or operational data as a limit when they could change the judgment; do not assume they are absent from the deployment.

Read [Deployment and operations decisions](references/deployment-operations-decisions.md) when judging image/build flags, credentials, probes, termination, memory limits, diagnostics, release gates, or rollouts. It supplies context-sensitive distinctions and links to primary documentation.

## Review questions

| Area | What to establish |
| --- | --- |
| Build and artifact | Does the release workflow invoke the intended build and produce the artifact it deploys? Are source, toolchain, dependencies, and flags identifiable from that workflow? Do the packaged binary, certificates, time zones, native libraries, and filesystem contents match runtime needs? Do cache and base-image choices preserve correctness and a viable update path? Grade dependency selection and repeatable resolution under Dependencies & Reproducibility. |
| CI and release | Do applicable checks run on the code and artifact that will ship? Can maintainers identify the source, toolchain, dependency set, and artifact being released? Where supply-chain evidence, vulnerability scanning, signing, or SBOMs are required by policy or threat model, is that evidence produced and checked? For modules, do tags and major-version paths fit Go's release rules? |
| Container and privileges | Does the runtime image contain what the program needs without unnecessary build tools, source, credentials, or writable privilege? Is the execution user and filesystem policy suitable for required ports and paths? Multi-stage and minimal images are useful options, not mandatory shapes. |
| Runtime configuration | Are required values parsed before serving, with clear failure on invalid configuration? Do secret delivery, access, rotation, and diagnostics fit the actual platform? Check whether credentials enter build layers, image metadata, logs, or other unintended outputs. |
| Health and traffic | If probes or routing gates exist, does liveness indicate a reason to restart and readiness indicate ability to receive the work actually routed to this instance? Is a startup probe needed for the observed startup behavior? Are checks cheap, bounded, and aligned with the platform's protocol and thresholds? |
| Termination and drain | Does the process receive the platform's stop signal, stop taking new work, and finish or explicitly hand off owned work within the grace period? Do HTTP, background jobs, long-lived connections, and telemetry have appropriate owners and budgets? Check the real routing and termination sequence before proposing a propagation delay. |
| Resources and diagnostics | Do container requests and limits, Go runtime settings, storage, and log egress fit measured workload and platform behavior? Is `GOMEMLIMIT` treated as a soft Go runtime limit rather than an OOM guarantee? Are diagnostic controls reachable by operators without exposing them to unintended callers? |
| Rollout and recovery | Can a new artifact be introduced and observed without violating availability or data compatibility requirements? Where schema or protocol changes span versions, can old and new versions coexist during rollout and rollback? Is a stalled rollout detectable, and is recovery actionable through the actual deployment system and operator procedure? |

Deployment assesses the configured build, packaging, release, and runtime path. Dependencies & Reproducibility primarily assesses graph selection and controlled inputs; Correctness & Compatibility assesses program contracts; Observability & Resilience assesses lifecycle and signal behavior; Security assesses exploitability; Performance assesses code-level costs; Testing assesses test signal. A release's wrong compiler, leaked credential, probe wiring, or grace-budget mismatch remains assessable here in solo use. Cross-reference shared causes in combined reports using the shared overlap rule.

## Grade deployment and operations

Classify each **distinct, substantiated** issue by its effect in this release path. A minor issue is a localized operational friction or low-impact gap; a moderate issue creates a plausible release failure, degraded operation, or material recovery burden; a major issue can break an important build, deployment, availability, or recovery contract under normal conditions; a critical issue creates severe systemic failure or defeats the release path's stated purpose. Explain prerequisites, blast radius, and whether a platform already mitigates the issue. A merge recommendation, if requested, is separate from the grade. Count root causes, not occurrences.

Apply the first matching row from the top. These anchors match the other Go review skills; explain context-dependent severity.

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

If the target implicates no build, packaging, release, configuration, runtime, or operations decision, return **Not applicable**. If the topic is relevant but essential artifact, workflow, platform, or runtime information is unavailable after reasonable inspection and could change the judgment, return **Insufficient evidence**. Explain what is missing and what would permit grading. A visible deployment defect can be graded even if other infrastructure is unavailable; do not use either state to avoid a supportable judgment.

## Report

Create a review record using the shared [record contract](../go-quality-report/references/review-record.md), then run its renderer. Reconcile candidate evidence and causes before assigning topic severity; record missing material evidence as unresolved. Use the rendered report for the saved artifact and final response unless the user requests another format. The shared helper is bundled with this plugin; other topic audits are not prerequisites.
