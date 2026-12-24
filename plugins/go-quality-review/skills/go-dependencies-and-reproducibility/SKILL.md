---
name: go-dependencies-and-reproducibility
description: Review and grade dependency selection, Go module integrity, toolchain and generation inputs, and repeatable builds for a defined Go changeset or code area. Use across libraries, CLIs, and services when modules, imports, workspaces, build tools, or build inputs change; not for a general vulnerability, runtime deployment, or test-quality audit.
metadata:
  review-contract: "5"
---

# Go Dependencies and Reproducibility Review

Review whether the specified Go source resolves the intended dependencies and can be built again from the stated source and build inputs on its supported targets. Give one Dependencies & Reproducibility grade based on the actual module and build context. Review only; do not edit files unless asked.

## Shared review contract

- Use this skill independently; other topic names identify related expertise, not prerequisites. Grade consequences within this skill's review questions even when another topic also applies. Mention confirmed issues wholly outside this topic separately as ungraded related findings; do not silently discard them or perform an unrelated audit.
- For a changeset, record the base/head revisions or supplied diff and grade introduced or worsened issues. Unchanged code is context unless the change newly exposes its defect. For a code-area review, grade existing issues in that named area. State the interpretation when the target is ambiguous.
- Follow the shared [source review sequence](../go-quality-report/references/source-review.md) within this topic; record coverage and limits. An omitted file in a partial excerpt is not a missing implementation. Distinguish supplied facts, inspected code, executed checks, and assumptions; never invent paths, line numbers, measurements, or command results. Use symbols or quoted snippets when files are unavailable.
- In a combined review, give a shared root cause one finding ID and a primary remediation owner; other topics cross-reference it. Keep each topic's grade faithful to its own assessed consequences, as in solo use. Do not add topic counts into a total: deduplicate shared IDs first. A production defect and a test gap are separate only when they need independent corrections.
- Review checks must preserve source and configuration. Run reproductions or commands that may alter module files, generated files, or build outputs in a disposable copy when needed. Respect the project's build mode and side-effect constraints; report blocked checks as limits.

## Establish the review boundary

1. Identify the exact changeset or code area and whether the deliverable is a reusable module, CLI, service, or several artifacts. Compare the changed `go.mod`, `go.sum`, `go.work`, imports, generation commands, build scripts, and relevant CI or release settings with the prior revision. Distinguish introduced issues from existing constraints. Do not infer that a file omitted from a partial excerpt is missing from the repository.
2. Establish the **resolution context**: main module or workspace; intended standalone consumer or release checkout; selected Go toolchain; supported Go versions and `GOOS`/`GOARCH`; build tags, `CGO_ENABLED`, native libraries, and relevant module environment. A passing workspace or warm-cache build does not establish that a clean standalone build works. Verify both modes when both matter.
3. Trace the **selected** graph and inputs, not just changed lines. For a changed module, inspect the effective version under minimal version selection, transitive requirements, `replace`/`exclude`/`retract`, and whether the import is used by production code, tests, or tooling. Establish whether new checksums, vendored content, local modules, generated files, or private-module access are needed by the documented build. Do not call every indirect change, old version, or absent `go.sum` an issue.
4. Use focused checks in a disposable copy when they may write sums, download inputs, or produce artifacts. Diagnostic choices include `go list -m all`, `go mod graph`, `go mod why -m`, `go mod verify`, and a build or test under the actual vendor/workspace/toolchain mode. For standalone non-vendored builds, `-mod=readonly` prevents required `go.mod` edits; it is not a blanket filesystem write guard. Do not override a shipped vendor build with readonly mode and then claim the vendor path passed. Use `go mod tidy -diff` only when the selected toolchain supports it. Prefer a clean checkout or isolated cache to test fresh resolution when the environment permits. Report exact commands, results, and which context they covered; do not claim a clean build, offline build, checksum verification, or byte-identical binary without actually checking it. Avoid `go get`, `go mod tidy` without `-diff`, or commands that rewrite module files during a review.
5. Report distinct root causes with file or command evidence and the affected target or consumer. Treat an unverified concern as a limit or question, not a grade-lowering defect. For each defect, propose the smallest correction that restores the stated dependency or rebuild contract; separate a required fix from optional hardening.

Read [Dependency and reproducibility decisions](references/dependency-reproducibility-decisions.md) when a judgment turns on `go.sum`, module selection, workspace or replace behavior, toolchain selection, private modules, vendoring, generators, or artifact identity. Check current primary Go documentation and the project's supported versions for version-sensitive claims.

## Review questions

| Area | What to establish |
| --- | --- |
| Selected modules | Does the committed module configuration select the intended versions on supported targets? Do direct, indirect, test, and tool dependencies resolve without an unexplained upgrade, accidental downgrade, or path mismatch? Check actual selection and use; the `// indirect` marker does not mean a module is absent from every build. |
| Integrity and availability | Are needed public module hashes available through `go.sum` or the configured checksum database for the build mode? Are private modules reachable through the stated authenticated path? Does a vendored tree, if used, match `go.mod`? Are local `replace` targets present in the distributable checkout? Judge the configured network and offline requirements, not a universal vendor or checksum policy. |
| Go and target versions | Does each supported build use a toolchain that accepts the module's `go` requirement and its dependencies? Does a `toolchain` suggestion or automatic download actually apply in that environment? Do build constraints, cgo, and native inputs resolve for the targets the project promises? |
| Generation and build inputs | If generated code or assets matter, can the stated source, generator version, and command reproduce them when needed? Are build-time downloads or floating versions controlled where they affect the shipped output? For a bit-for-bit reproducibility claim, are relevant flags, VCS state, paths, timestamps, cgo toolchain, and packaging inputs specified or controlled? |
| Change discipline | Can a fresh checkout perform the documented build without uncommitted module edits or hidden local state? Are graph changes reviewed for their actual effect, including support-policy changes, rather than accepted solely because `go mod tidy` or a warm local build passes? |

Dependencies & Reproducibility assesses selected graphs, toolchains, generation, and build-input resolution. Correctness & Compatibility primarily assesses behavior after those inputs are selected; Security assesses vulnerability; Architecture assesses runtime dependency boundaries; Deployment & Operations assesses artifact delivery and runtime wiring; Testing assesses regression signal. A supported build failure remains assessable here in solo use. Do not require newest versions, vendoring, a particular proxy, or byte-identical binaries without a demonstrated contract and consequence.

## Grade dependencies and reproducibility

Classify each **distinct, substantiated** issue by the reach of its dependency or rebuild failure. A minor issue is localized friction with a low-impact, repeatable workaround; a moderate issue makes a plausible development or regeneration path drift or fail while current shipped builds remain repeatable; a major issue breaks an important supported build, module consumer, or declared artifact path, or leaves a material build input uncontrolled; a critical issue causes severe, broad loss of ability to reproduce the core deliverable or makes essential production dependency contents untraceable across the release path. An important build failure can still be **major** when its demonstrated reach is one target or consumer. Reserve F for evidence of critical reach, not a missing preferred file or a single failing command. Explain the target, prerequisites, and impact. A merge recommendation, if requested, is separate from the grade. Count root causes, not every affected package or checksum line.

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

If the target changes no dependency or build input and presents no dependency or rebuild decision to assess, return **Not applicable**. If the topic is relevant but essential module, build, target, or release context is unavailable after reasonable inspection and could change the judgment, return **Insufficient evidence**. Explain what is missing and what would permit grading. A confirmed failure can still be graded when other paths are unknown; do not use either state to avoid a supportable judgment.

## Report

Create a review record using the shared [record contract](../go-quality-report/references/review-record.md), then run its renderer. Reconcile candidate evidence and causes before assigning topic severity; record missing material evidence as unresolved. Use the rendered report for the saved artifact and final response unless the user requests another format. The shared helper is bundled with this plugin; other topic audits are not prerequisites.
