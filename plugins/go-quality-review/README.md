# Go quality review

This plugin contains one overall Go review skill and nine topic skills. Use [go-quality-report](skills/go-quality-report/SKILL.md) for a full changeset or code-area review. It delegates the relevant topic skills, reconciles shared findings, and reports [engineering quality and defect risk](skills/go-quality-report/references/grading.md) side by side. Code-area grades use the [maintainability profile](skills/go-quality-report/references/maintainability.md). PR grades assess the patch and are capped by introduced or worsened defects. The profile assesses clarity, change locality, cohesion, abstraction cost, rule ownership, testability and complexity hotspots, with evidence and confidence; it can also be requested on its own. For repeat codebase audits, the reviewer completes independent discovery, then traces each prior outcome and current origin in a [verified comparison](skills/go-quality-report/references/repeat-audits.md). Use a topic skill directly for a narrower review.

**Upgrading to v0.5.0** — An engineering A can coexist with a critical defect. If an existing grade gate required A or better and no findings, require both the target grade and `Clear` defect risk. An unassessed risk or a lower bound cannot satisfy that gate. Version 2 report titles show both values. Version 1 records keep their original grades and headings.

Reviewers count problems worth fixing under credible use or ordinary maintenance. They credit simple designs that prevent failures or keep changes local. Repeat audits distinguish verified fixes, reclassified observations, defects introduced since the baseline and newly discovered older behavior.

| Topic | Skill |
| --- | --- |
| Architecture and Design | [go-architecture-and-design](skills/go-architecture-and-design/SKILL.md) |
| Code Quality and Go Idioms | [go-code-quality-and-idioms](skills/go-code-quality-and-idioms/SKILL.md) |
| Correctness and Compatibility | [go-correctness-and-compatibility](skills/go-correctness-and-compatibility/SKILL.md) |
| Dependencies and Reproducibility | [go-dependencies-and-reproducibility](skills/go-dependencies-and-reproducibility/SKILL.md) |
| Deployment and Operations | [go-deployment-and-operations](skills/go-deployment-and-operations/SKILL.md) |
| Observability and Resilience | [go-observability-and-resilience](skills/go-observability-and-resilience/SKILL.md) |
| Performance and Resource Management | [go-performance-and-resource-management](skills/go-performance-and-resource-management/SKILL.md) |
| Security | [go-security](skills/go-security/SKILL.md) |
| Testing | [go-testing](skills/go-testing/SKILL.md) |

Install the package together: topic skills share the record contract and standard-library Python renderer in `go-quality-report`. Each topic still reviews independently; an overall review uses the applicable topic skills. Evaluation inputs live under the source repository's `tests/go-quality-review/` tree and are not bundled. Generated evaluation outputs belong outside the checkout.
