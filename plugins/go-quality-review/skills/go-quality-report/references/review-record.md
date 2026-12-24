# Review record v2

Use this record for standalone topic cards and reconciled overall reviews. Python 3.10+ and the installed `go-quality-review` package are sufficient; no third-party runtime packages or source-repository files are needed. Resolve the script relative to this reference, then invoke its absolute path from any working directory:

```sh
python3 /absolute/path/to/go-quality-report/scripts/render.py /output/review.json --output /output/report.md
python3 /absolute/path/to/go-quality-report/scripts/render.py /output/review.json --topic go-security
```

Without `--output`, Markdown goes to stdout. `--topic` projects a topic from an overall record. Keep records and generated reports in the host's scratch/artifact directory, outside the reviewed checkout. Deliver the rendered report without rewriting its tables, counts or field labels unless the user requests a different presentation. If Python is unavailable, disclose the limitation and follow the [same output structure](reporting.md) manually; do not claim deterministic rendering.

## From candidates to a record

Apply the [source review sequence](source-review.md). In `trigger` identify realistic preconditions. In `analysis` weigh counterevidence and the cost of the smallest effective change against leaving the code alone. In `rationale` explain priorities and any verified simplicity worth preserving. Use `strengths` for concrete positive evidence.

`findings` contains admitted canonical causes. Give each its own correction and primary owner; merge symptoms fixed by the same correction. `assessments` preserves independently supported topic consequences and severities. Namespace original worker IDs in `sources`; split a source ID into explicit subclaims if it contains independent causes. Use `decisions` for consequential rejected, unresolved, merged or out-of-scope related candidates, not every search lead. `unresolved` means missing evidence that could change the assessment and automatically creates a coverage gap for its topics. Omit incidental refinements. For a consequential proposal that fails the admission test, use `rejected` and explain why.

Use version 2 for new reviews. Version 1 preserves historical results. The renderer validates references and calculates topic, change or engineering grades with risk. It neither discovers omissions nor proves evidence, severity, independence or coverage. Reconcile those before rendering; never adjust finding counts to obtain a desired grade.

## Fields

All fields below are required unless marked optional. Unknown fields and duplicate JSON keys are errors. Text must be nonempty; text arrays may be empty unless stated otherwise. Strings can contain Markdown links and inline code; whitespace is folded for stable fields/tables. Link long logs and traces instead of embedding them.

| Object | Fields |
| --- | --- |
| Record | `version: 2`, `report`, `mode`, `scope`, `rationale`, `topics`, `findings`, `decisions`, `strengths`, `safeguards`, `checks`, `limits`; optional `maintainability` (required for overall) |
| Topic | `id` (installed topic skill name), `rationale`, nonempty `coverage`, `cards` (Markdown references; empty for a direct review) |
| Coverage | `id` (unique within topic), `status`, `reason` |
| Finding | `id` (`F1`, etc.), `title`, `cause`, `status`, `trigger`, nonempty `evidence`, `analysis`, nonempty `assessments`, `owner`, `correction`, `verification` (proposed checks), nonempty `sources` (unique provenance IDs across findings), `release` (nonempty text required for major or critical, optional otherwise) |
| Assessment | `topic`, `severity`, `consequence` (effect and severity rationale); optional `systemic` (boolean, default false), `reach` (required for critical or systemic major) |
| Evidence | `kind`, `reference` (source location, command/log or supplied artifact), `text` (supported observation) |
| Decision | `id` (`D1`, etc.), `title`, `disposition`, nonempty `topics`, `reason`, nonempty `evidence`; `finding_id` required only for `merged` |
| Strength | `id` (`G1`, etc.), nonempty `topics`, `description`, nonempty `evidence`, optional boolean `exceptional` for topic credit |
| Safeguard | `id` (`S1`, etc.), nonempty `topics`, `risk` (canonical distinct risk), nonempty `evidence`, `nonroutine` (boolean) |
| Check | `kind`, `command` (exact command or named check), `result` (outcome or why not run) |
| Maintainability | `rows` (all seven dimensions), `cleanliness`, `structure`, `extensibility`, optional `impact` only with a Weak row (local by default, systemic, widespread or fundamental) |
| Profile row | `dimension`, `rating`, `confidence`, `evidence` (including counterevidence and labels), `limits` (scope and next validation) |

Enums and relationships:

- `report`: `overall` or one of the nine topic skill names. Overall records require all nine topics, including justified irrelevance; standalone records require exactly their named topic. Topic references must resolve within the record, except `related` decisions may name any installed topic. `mode`: `changeset` or `code-area`; include exact revisions/snapshot, exclusions and relevant runtime context in `scope`.
- Coverage `status`: `complete`, `not_applicable`, `pending`, `partial`, `unavailable`. Findings, strengths, safeguards and unresolved decisions cannot target a wholly not-applicable topic.
- Finding `status`: `introduced`, `worsened`, `existing-in-scope`; changeset findings cannot be `existing-in-scope`. Severity: `critical`, `major`, `moderate`, `minor`. Only major may be systemic. Overall severity is the greatest supported topic consequence; shared causes count once overall and once in each affected topic.
- Evidence `kind`: `inspected`, `executed`, `supplied`. Check `kind`: `executed`, `supplied`, `not_run`. Proposed verification belongs in the finding, never among executed checks.
- Decision `disposition`: `rejected`, `unresolved`, `merged`, `related`. Use `related` for confirmed observations outside the graded scope; state the boundary in `reason`. Related observations stay visible without deductions or coverage gaps. A merge target must exist and cover the decision's topics. Unresolved decisions limit defect coverage and block complete change and topic grades. Preserve confirmed findings.
- IDs are unique within each collection. Omit authored grades and counts: the renderer computes them. Use [grading](grading.md) to distinguish engineering grades, change grades and topic findings. A clean topic or change grade requires a verified strength. Code-area engineering grades use the profile, and defect risk uses coverage and findings. Safeguards are optional evidence and have no numerical bonus.
- Profile dimensions, ratings and confidence use [maintainability.md](maintainability.md). Explain elevated weakness impact in row evidence. Include a concrete exercised example for each Exceptional rating. A justified Not applicable row is excluded from calculation. Use `Not demonstrated` with a reason for unassessed dimensions.

For each finding use `trigger` for the workflow and prerequisites, `analysis` for reachability, exposure and tradeoffs, `correction` for the smallest effective fix, and `release` for the affected release, interim containment and clearing check. Record unknown exposure explicitly. For repeat audits follow [repeat audits](repeat-audits.md).

Historical v1 records still render under their original rules. Use them directly as baselines. Keep the old record intact when rescoring a copy with new fields and matched evidence.

## Complete standalone example

```json
{
  "version": 2,
  "report": "go-code-quality-and-idioms",
  "mode": "code-area",
  "scope": "transport at abc123; login and refresh handlers and their consumers",
  "rationale": "Keep the shared cookie constructors. Log each refresh failure once to simplify triage.",
  "topics": [{
    "id": "go-code-quality-and-idioms",
    "rationale": "Duplicate records complicate triage of a single failed refresh.",
    "coverage": [{"id": "transport", "status": "complete", "reason": "All issuance paths, cookie helpers and failure logs inspected."}],
    "cards": []
  }],
  "findings": [{
    "id": "F1",
    "title": "Two diagnostics for one failed refresh",
    "cause": "The refresh helper and its caller both log the same error",
    "status": "existing-in-scope",
    "trigger": "A refresh request fails and support checks the failure log.",
    "evidence": [{"kind": "inspected", "reference": "refresh.go:80,130", "text": "Both sites emit the same failure event for one request. Only the caller adds the request ID."}],
    "analysis": "The caller always records the failure and is the only consumer. Deleting the inner log preserves the diagnostic and saves support a manual cross-check.",
    "assessments": [{"topic": "go-code-quality-and-idioms", "severity": "minor", "consequence": "Triage has to distinguish duplicate events from a second attempt. This affects one endpoint and leaves retry behavior intact."}],
    "owner": "transport",
    "correction": "Delete the helper log and keep returning the error.",
    "verification": "Force one refresh failure and check for a single event with the request ID.",
    "sources": ["transport/code-quality/F1"]
  }],
  "decisions": [],
  "strengths": [{"id": "G1", "topics": ["go-code-quality-and-idioms"], "description": "Cookie attributes have one owner.", "evidence": [{"kind": "inspected", "reference": "cookies.go:20", "text": "All handlers use the shared cookie constructors."}]}],
  "safeguards": [],
  "checks": [],
  "limits": ["Source inspection only; no tests executed."]
}
```

This example renders A- with one minor finding. Its paths are illustrative, not evidence about a real checkout. For zero findings use an empty `findings` array; complete scope still needs a verified relevant strength for A. Incomplete topic coverage yields Insufficient evidence for that topic. Retain any confirmed findings with a lower bound on risk.
