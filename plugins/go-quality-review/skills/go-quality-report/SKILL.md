---
name: go-quality-report
description: Orchestrate a comprehensive graded Go quality review of a changeset, codebase, package, or supplied code. Use when the user wants an overall report across relevant Go quality topics, delegated report cards, a repeat audit, a maintainability comparison, or a pre-merge quality assessment; use a single topic skill for a specifically limited topic review.
metadata:
  review-contract: "5"
---

# Go Quality Report

Report engineering quality, defect risk and verified progress independently. Use the nine topic skills for the applicable scope. Review only; fixes, installation, publication and merge actions require their own user request. This skill needs the applicable topic skills, discovered by name through the host or a local skill catalog. It does not contain substitutes for them.

## 1. Fix the target

Use the user's explicit target. For a changeset, record exact base/head or the supplied patch; for staged, unstaged or untracked work, record the actual snapshot and included paths. For a codebase/code-area review, record the revision/snapshot and named area. Ask a focused question only if plausible interpretations materially change what gets reviewed. Offer observed choices; do not guess a default branch or silently substitute the current checkout for a requested revision.

For maintainability-only requests, read [maintainability](references/maintainability.md), assess that profile, and do not invent or rerun unrelated risk grades. For repositories and packages, grade the maintainability profile. For a PR, assess only what the patch introduces, worsens or newly exposes. Judge whether requirements are met with proportionate complexity and verification. Assess affected dimensions and justify exclusions.

Inspect metadata and file inventory first: relevant instructions, changed paths/statistics, modules, project type, support versions and tests/build configuration. Delegate deeper discovery for a large tree. Track later source changes and invalidate affected cards. Non-Go files such as migrations, CI, schemas and manifests can affect Go quality. If nothing implicates the Go topics, return Not applicable with scope and reason.

## 2. Map coverage and bounded work

Read [orchestration](references/orchestration.md) to discover topic skills, route risks, size work and dispatch workers. In the coverage manifest, save the revision, included modules and artifacts, exclusions, package and caller guarantees, topic assignments, plugin/rubric version, available checks, and model/effort when known. Keep finding titles, outcomes and grades out of this manifest so a later blind pass can reuse it. Assign cross-boundary and repository-wide obligations explicitly.

For a repeat audit, look for the previous scope-only manifest before dispatch. Reuse comparable obligations and record changes in scope or available evidence. If the earlier manifest contains results, derive the coverage from the current source independently. Follow [repeat audits](references/repeat-audits.md) for the later source rechecks.

Start with coherent domains or behavior boundaries; combine a small change into one packet and split large ones further. Select topic combinations per packet, not one agent per skill by default. Every topic is considered, but invoke only those with a relevant review question. Record why topics are not applicable; unavailable evidence or missing skills are coverage gaps, not irrelevance. Related files can be read to trace effects. Changeset grades include only introduced, worsened or newly exposed defects; code-area grades include existing in-scope defects.

## 3. Dispatch and collect

Use the host's available delegation API. Give each worker the precise target, bounded paths/contracts, resolved topic-skill locations, relevant context, read-only constraints and artifact destination. Workers follow each assigned skill and the shared [source review sequence](references/source-review.md): behavior traces, consumer-backed maintenance assessment, then evidence reconciliation. Collect a structured record and rendered card per topic, inspected coverage and a short handoff. Do not send expected findings or preselect grades.

Choose permitted model capabilities and reasoning effort for the task; respect user pins and actual host support. Use bounded queues within concurrency limits. If delegation is unavailable, review bounded packets sequentially with the same skills and disclose that limitation. Missing applicable skills stay explicitly unassessed.

Keep the orchestrator context to the manifest, compact card summaries, finding index and unresolved questions. Store full cards and evidence in artifacts; retrieve relevant portions for reconciliation. Follow [artifact and output contract](references/reporting.md). Do not paste entire files, logs or repeated cards into synthesis context.

## 4. Reconcile and close coverage

Read [grading and reconciliation](references/grading.md). Reapply the [source review sequence](references/source-review.md) to worker recommendations. Challenge the need for extra code, especially for unusual inputs. Look for a smaller fix and record where the existing design is simpler and sufficient. Namespaced local finding IDs prevent collisions. Deduplicate the same causal defect across chunks/topics, retaining separate independently actionable defects. Resolve contradictions against evidence, not votes or the most alarming label. Return focused questions to workers or inspect the necessary code. Keep original records and cards; reconcile into one canonical record with source IDs and accepted corrections.

Perform targeted boundary reviews and close remaining material obligations. Retry/reassign an incomplete packet only with a concrete recovery plan; repeated identical blocked attempts add no evidence. Respect user time/cost constraints and report residual gaps. Sampling or a completed subset must not become a full-codebase claim.

For a code-area audit, save the independent current findings before reading earlier findings or issue dispositions. Keep discovery workers blind to those results. After discovery, check the repository's instructions, saved reports or audit tracker for a comparable earlier audit, even when the user supplied no baseline. Follow [repeat audits](references/repeat-audits.md) to verify prior outcomes, trace current origins and prepare the comparison inputs. If the baseline is missing or the scopes differ, state the limit explicitly. A new audit can still establish today's behavior.

## 5. Grade and report

Use the [grading rules](references/grading.md) and record v2. Show the engineering or change grade beside peak defect risk. State the affected path, release decision, containment and clearing evidence for each major or critical issue. A high engineering grade never authorizes shipping. Compare progress only on matched evidence.

Use the [review record](references/review-record.md) for canonical findings, topic assessments, coverage and ungraded decisions. Render the final report once. For a comparable repeat audit, use the [comparison command](references/repeat-audits.md) with both `--prior` and `--reconciliation`. Otherwise run `python3 /absolute/path/to/go-quality-report/scripts/render.py /output/review.json --output /output/report.md`, resolving the script relative to this skill. The renderer validates its inputs and computes the unique overall and per-topic grades. Python 3.10+ needs no additional packages. If unavailable, disclose that limit and follow the [report structure](references/reporting.md) manually.

Lead the rationale with what merits action, what should stay simple and why. Scope any release advice to the affected path. Deliver the rendered report with its full findings table and details unless the user requests another format. Gaps in defect coverage limit risk and block full topic and change grades. For code areas, withhold the engineering grade only when profile evidence is insufficient. Topic cards and provenance remain linked for inspection.
Apply [maintainability](references/maintainability.md) alongside the defect report: seven evidence-backed ratings with confidence, representative change scenarios, and separate conclusions on cleanliness, structure and extensibility. Grade only when the applicable dimensions have sufficient evidence.
