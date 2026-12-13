# Repeat audits

1. Reuse a comparable audit's scope-only manifest when available. Keep the package and caller guarantees stable, adding changed obligations explicitly. If the only earlier artifact contains findings, derive the current scope from source first. Finish independent discovery and save its findings before consulting earlier grades, findings or issue dispositions. Disclose any prior exposure.
2. Select the latest earlier **comparable** scope and revision. Check the repository’s instructions, nearby reports and audit tracking issues. Record both revisions, exclusions and evidence locations. If an advertised baseline cannot be retrieved, say where you looked, deliver the current report and mark the comparison unavailable. Never manufacture an empty baseline.
3. Use the original overall code-area `review.json` when available. For a Markdown-only overall code-area audit, transcribe its finding IDs and titles into an index such as `{"scope":"repository, modules and revision","findings":[{"id":"F1","title":"..."}]}`. Use letters (A–Z, a–z), digits, periods, underscores or hyphens for index IDs. If an original ID needs a local alias, retain the original in its title. Check that index against the original list, details and declared count before use. Retain its source link. A first audit needs no comparison.
4. Recheck each earlier finding at its original trigger and consumer boundary. Cite a regression check or current source trace for a source fix, and the containing module tag or selected dependency for a shipped fix. Issue closure alone establishes neither. Inspect history for each current finding's origin. Use `unverified` or `unknown` on the respective side when evidence is missing. Identify scope, rubric or check differences that limit comparison in the report's scope or rationale. Compare letters only when the scope and grading rules match.
5. Supply a row for each ID on its own side in `reconciliation.json`. Match by cause and behavior. IDs are local to each report and links can be many-to-many. Add every reverified, still-applicable cause to the final record even when fresh discovery missed it or the letter stays the same. Preserve the blind record and identify additions in the rationale. If a prior cause remains outside today's assessed coverage, explain its empty links and the coverage limit. Keep release decisions tied to the specific consumer consequence and evidence that clears it.

Prior dispositions: `fixed_in_source`, `shipped`, `still_open`, `superseded`, `unverified`. Current origins: `carried_forward`, `fix_consequence`, `new_feature`, `other_change`, `pre_existing`, `unknown`.

When the repository already runs rule-based checks, retain the rule ID, tool version, configuration and scope with the evidence. Compare equivalent runs and verify the original behavior before treating a disappeared alert as fixed. A rule change, suppression or excluded path can also clear an alert. A line-coverage increase can guide inspection of a regression test; check which incorrect outcome its assertions would catch. Merge a tool alert and an independent discovery when the same correction resolves both.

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
