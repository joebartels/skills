# Source review sequence

Use this for topic reviews and overall reconciliation. With supplied facts only, distinguish them from fresh inspection.

## Trace the effect

Start at a supported caller, public guarantee, trust boundary or routine maintenance task. Follow an ordinary case and the disputed trigger through guards, rule owners and the caller's next action. Check the closest working case and evidence against the claim. For testing, name the plausible regression that would pass and check whether another assertion already catches it. Source tracing can suffice. Record coverage and material gaps.

A deterministic probe shows what happens under its preconditions. Establish how those preconditions arise. A public contract, credible adversarial input or legitimate failure timing can suffice without an incident or known deployed consumer. State what exposure remains unknown. Keep rare risks with serious consequences, such as cancellation leaving writes committed after a promised rollback. Limit release advice to the affected use and give a safe workaround when possible.

## Decide whether to recommend work

Severity follows the demonstrated consequence. An important supported-contract failure is normally major even with a one-line fix. Keep unproven claims ungraded instead of treating uncertainty as minor.

An empty findings list is a valid outcome. Evidence of coverage matters more than finding volume. Would a maintainer reasonably make this change for its own benefit if there were no grade? Compare leaving the code alone with the smallest response that preserves the contract. Include costs to callers, implementation, tests and future changes. Reject fixes that make the system harder to maintain without a commensurate benefit. Reuse an existing mechanism before adding configuration, abstractions or test infrastructure.

- **Count** a real failure, material verification gap or concrete maintenance burden worth fixing. State who pays the cost, under what conditions and what the correction buys. When a serious defect needs a costly fix, retain the finding and describe containment or tradeoffs.
- **Leave out** preferences, incidental cleanup and speculative defenses. Group useful opportunistic edits briefly in the rationale only if they help with work already recommended. Do not generate a parallel backlog. If a proposed optimization needs workload evidence, identify what would justify revisiting it only when material to the user's decision.
- **Distinguish missing evidence from unsupported use.** If an essential question about supported behavior remains open, record the missing evidence and coverage limit. A contrived case outside the contract creates no such gap. For example, a test double whose error method panics rarely justifies defensive recovery throughout a library. Check the producer, documented boundary and untrusted inputs before deciding.

## Check the cost of complexity

For a removal or consolidation, trace production callers, interface and method-value uses, and tests protecting independent behavior. Distinguish tests of a helper itself from tests that rely on it to detect a separate regression. Preserve required guarantees. Prefer deletion, an existing operation, a local check or an explicit precondition where sufficient. Do not narrow a supported contract silently. For a proposed abstraction, name the current decision it centralizes and the coordination it removes. A few straightforward local repetitions can be easier to maintain than a shared helper with flags.

Credit verified simplicity in strengths. Show what responsibility stays local, what invalid state cannot arise or which changes no longer require coordinated edits. A design that removes a meaningful failure mode can qualify as a safeguard with evidence. Extra layers, line counts and a clean run alone earn no credit.

Reconcile by cause and demonstrated effect. Count a test gap separately only if it merits independent work after the production correction and its regression check. Use the existing record fields for evidence, counterevidence, decisions and coverage.
