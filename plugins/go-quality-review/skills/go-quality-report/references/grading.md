# Reconciliation and overall grading

## Establish the evidence before counting

1. Validate scope, coverage and provenance. Reapply the [source review sequence](source-review.md) even when multiple cards agree. Test the strongest case for leaving the code alone. Record the credible path, consequence, counterevidence and benefit of the smallest proportionate response. Keep consequential rejections, merges and unresolved material questions in `decisions`.
2. Namespace each local ID as `chunk/topic/local-id`; local F1 is not globally unique. Build one canonical finding per independently actionable cause, retaining all source-card IDs and evidence. Merge repeated symptoms when the same causal correction resolves them; shared wording, location or severity alone is insufficient. A production fix and a test change remain distinct only when independently necessary.
3. For each unique cause, use its greatest **supported** consequence across topics for the overall severity. A critical label requires supported severe/broad/irreversible reach. A systemic major requires demonstrated multiple distinct important boundaries/workflows, not repeated filenames or many agent mentions. Ask the responsible worker to substantiate a disputed classification; do not average disagreement or blindly accept the largest label. Mark unresolved material disputes as gaps in the affected review topics.
4. Preserve original cards and record accepted corrections, canonical IDs, owners and topic-specific consequences. Reconcile maintenance overlap by consequence: local repeated implementation belongs to Code Quality; unnecessary API/dependency plumbing belongs to Architecture. A second label for the same cost does not justify another topic deduction. Distinct supported effects can still affect both topics with different severities. Recompute rollups from unique in-topic causes, not the mean or worst chunk grade.
5. Look for solutions where a smaller design removed a failure mode or kept a common edit local. A verified strength describes the result. Complexity, counts of safeguards and absence of bugs alone cannot establish excellence.

## Engineering quality

For a repository, package or code area, assess the [seven dimensions](maintainability.md) independently of finding counts. A defect affects a dimension only through a separately demonstrated structural cost. Use the first applicable rule. Return Insufficient evidence if no dimension applies or any applicable dimension lacks evidence or has Low confidence. A defect coverage gap limits risk independently. If it also prevents a profile judgment, mark the affected dimension Not demonstrated. Explain exclusions. Never mark a missing assessment inapplicable.

| Engineering grade | Evidence |
| --- | --- |
| F | Fundamental inability to maintain the system safely |
| D | Widespread obstacles to ordinary changes |
| C | Systemic weakness or multiple Weak dimensions |
| B− | One localized Weak dimension |
| A+ | Every applicable dimension at least Strong, at least four of seven Exceptional |
| A | At least five of seven Strong or better, remainder Adequate |
| A− | At least four of seven Strong or better, remainder Adequate |
| B+ | At least three of seven Strong or better, remainder Adequate |
| B | Remaining sound profiles, all at least Adequate |

Scale the thresholds by the applicable count, rounding required counts up. Scope impact beyond a local weakness needs evidence in the affected rows. Do not average topic grades. A profile-only request uses these anchors without implying any defect review.

## Defect risk and release decisions

Peak confirmed severity determines risk. Critical maps to Critical, major to High, moderate to Moderate and minor to Low. Clear requires complete applicable review and no findings. A missing strength alone cannot change defect risk. Retain all counts. Incomplete risk coverage sets a lower bound from confirmed findings or Unassessed if none. Preserve Not applicable for irrelevant scopes. State the affected release path, temporary mitigation and clearing check for every major or critical risk. Keep unaffected releases separate. A letter cannot cancel a risk.

## Changesets and topic reviews

For a PR, check intent, tests, scope, ownership and the cost of the change. Grade the change against affected dimensions only. Missing defect coverage blocks a change grade. A sound patch with complete evidence, a verified strength, no actionable findings and no Weak dimension earns A, or A+ with exceptional evidence under the profile rule. A weakness or new defect caps that grade at the lower of its structural grade and the topic rubric below. A project requiring A or better can enforce that rule independently of historical debt. Never offer approval from the grade alone.

Use the following count anchors for standalone topic cards and change defect caps only. Preserve each topic’s own consequences. A+ on a topic requires an explicitly evidenced exceptional strength. No safeguard quota applies.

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

## Calculation and history

[Review record v2](review-record.md) is the authoring format. The renderer deduplicates by canonical finding ID and computes risk, grade and repeat comparisons. Reviewers verify admission, independence, evidence, scope and actual release impact. Version 1 records and the legacy grade.py ledger CLI keep their original defect arithmetic for historical comparisons. Never relabel an old letter as an engineering grade.
