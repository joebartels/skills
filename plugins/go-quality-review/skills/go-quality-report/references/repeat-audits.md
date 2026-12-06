# Repeat audits

1. Finish the ordinary code-area review and save its independently discovered findings with their IDs. When a prior audit is explicitly supplied, hold its contents for this stage. If prior findings were already visible, disclose that limit on independence.
2. Select the latest earlier **comparable** scope and revision. Check the repository’s instructions, nearby reports and audit tracking issues. Record both revisions, exclusions and evidence locations. If an advertised baseline cannot be retrieved, say where you looked, deliver the current report and mark the comparison unavailable. Never manufacture an empty baseline.
3. Use the original overall code-area `review.json` when available. For a Markdown-only overall code-area audit, transcribe its finding IDs and titles into an index such as `{"scope":"repository, modules and revision","findings":[{"id":"F1","title":"..."}]}`. Use letters (A–Z, a–z), digits, periods, underscores or hyphens for index IDs. If an original ID needs a local alias, retain the original in its title. Check that index against the original list, details and declared count before use. Retain its source link. A first audit needs no comparison.
4. Trace each earlier finding through the current consumer path. Use merge, test and tag evidence to distinguish a source fix from a shipped fix. For each current finding inspect history at the earlier revision before assigning an origin. If the evidence is inconclusive, use `unknown`. Separate releasable follow-ups from risks that block a specific change or module release. Record the consequence and what would clear the blocker.
5. Supply a row for each ID on its own side in `reconciliation.json`. Match by cause and behavior. IDs are local to each report. Cross-links are reciprocal and may be many-to-many. A previously known defect missed by the independent pass can remain `still_open` with an empty link list and evidence explaining when it resurfaced. If that recheck uncovers material evidence that changes today's grade, preserve the independent discovery record, disclose the addition and validate the final report again.

Prior dispositions: `fixed_in_source`, `shipped`, `still_open`, `superseded`, `unverified`. Current origins: `carried_forward`, `fix_consequence`, `new_feature`, `other_change`, `pre_existing`, `unknown`.

Link a `carried_forward` finding to every `still_open` prior finding whose cause persists. For a `fix_consequence`, link the earlier finding(s) the change attempted to fix. A partial fix can introduce another defect while the original remains open. Leave the links empty if the fix addressed a defect outside the earlier audit. All other origins use empty link lists.

```json
{
  "prior": [{"id":"F1","disposition":"still_open","current_ids":["F4"],"evidence":"Current probe still returns success; link to result."}],
  "current": [{"id":"F4","origin":"carried_forward","prior_ids":["F1"],"evidence":"Both probes exercise the same caller path."}]
}
```

Resolve the renderer relative to the installed skill and the inputs relative to the audit artifact directory. Invoke their absolute paths from any working directory:

```sh
python3 /absolute/path/to/go-quality-report/scripts/render.py /output/review.json \
  --prior /output/prior.json --reconciliation /output/reconciliation.json --output /output/report.md
```

The renderer validates ID coverage before writing the comparison. The reviewer owns the evidence and ship decision. Retain the current structured record for the next audit; publish externally only when authorized.
