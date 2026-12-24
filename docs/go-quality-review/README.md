# Go quality review skills

Use **[go-quality-report](../../plugins/go-quality-review/skills/go-quality-report/SKILL.md)** for an overall review of a Go changeset, codebase or code area. It scopes and chunks the target, delegates relevant combinations of the nine topic skills, reconciles shared findings, and reports the engineering or change grade alongside defect risk. The ten runtime skills live under `plugins/go-quality-review/skills/` and install as one package.

Nine standalone review skills assess a defined changeset or code area across Go libraries, CLIs, and services. Each skill contains its grading rules and decision references; all use the shared structured record and renderer. Other topic names are navigation and ownership guidance. The handbooks in [resources](resources/) are authoring background and are not required at review time. Maintained evaluation inputs and tests live under `tests/go-quality-review/`, outside the installable package. Generate run artifacts outside the checkout.

## Shared reporting and grading

Read the [grading rules](../../plugins/go-quality-review/skills/go-quality-report/references/grading.md) before assigning a grade. Overall code-area reviews derive engineering quality from seven evidence-backed dimensions. A changeset is assessed on the affected dimensions and capped by introduced or worsened defects. Standalone topics keep severity anchors. Reviewers can recognize an exceptional simple solution through verified outcomes without counting safeguards.

Keep the grade and peak confirmed risk together. Count each cause once using its greatest supported consequence. Preserve topic-specific consequences. State containment and verification for every major or critical risk, even in well-designed code. For repeat reviews separate confirmed regressions from discoveries and show whether comparable maintenance work changed.

Apply the [source review sequence](../../plugins/go-quality-review/skills/go-quality-report/references/source-review.md) before counting a finding. Look for a credible trigger, real consequence and proportionate response. Credit simple designs that remove risks or keep routine changes local. Keep incidental cleanup and speculative defenses out of the grade. A rare serious failure on a supported path still counts.

The shared instruction contract is maintained in [review-contract.json](../../tests/go-quality-review/shared/review-contract.json) and embedded in each skill. It is not a runtime dependency. Update the contract and the embedded copies together when changing shared behavior; topic-specific severity definitions and decision references remain local.

## Validation and behavioral evaluations

From the repository root, with Python 3.10+ and PyYAML available:

```sh
python3 scripts/validate.py
python3 scripts/validate.py --reports /path/to/run
python3 scripts/validate.py --report-file /path/to/report.md
python3 -m unittest discover -s tests/go-quality-review -p 'test*.py'
```

Validation checks harness manifests and catalogs, frontmatter, matching grade/report contracts, local-reference portability, evaluation inputs, and fixture paths. `--report-file` checks a standalone topic or overall report. `--reports` checks the nine topic evaluation suites at `/path/to/run/<skill-name>/<case-id>.md`; umbrella planning scenarios remain separate from complete reports. Report checks cover section order, table/detail correspondence, severity counts, grade arithmetic, and correction/verification fields. They cannot establish that evidence, severity, systemic reach, or claims of exceptional quality are correct. Contract 5 uses review record version 2. Version 1 inputs retain their historical grading and presentation.

Each skill's `tests/go-quality-review/<skill>/evals/evals.json` contains behavioral tasks and expected outcomes, not Python tests. For a behavioral run:

1. Give an evaluator the skill, relevant references, one case's prompt, and any listed fixture files. Withhold expected outcomes and assertions. Use a fresh evaluator context per case where feasible; disclose batching when used.
2. Save the actual review, including command evidence and limits. Use disposable copies for reproductions; some fixtures intentionally contain bugs and their tests are expected to fail.
3. Have a separate reviewer check the saved response against the assertions and the underlying evidence. Record unsupported expectations separately from agent errors; do not equate exact wording with quality.
4. Compare the released and candidate skills on identical revisions, scope, reviewer settings and check budgets. Repeat each in fresh contexts. Group findings by trigger, consequence and correction before comparing grades. Report pairwise finding overlap (intersection divided by union, or 100% for two empty sets), severity agreement on shared causes and agreement on the letter. If no shared cause has comparable severity, report severity agreement as unavailable. Use known defective and repaired revisions, with expected outcomes withheld. Count confirmed defects found, repaired issues reported again, and independently verified novel concerns. Keep controls for limited evidence, inapplicable topics and grade boundaries. Retain per-run records and note coverage or budget differences.

Track **verified discovery yield** alongside agreement. Have a reviewer check each distinct cause against the source and an ordinary working control, withholding its frequency and trial arm. Record the evidence for `supported`, `contradicted` or `unresolved` before counting. For one packet and strategy, pass the cause IDs from each completed run to `python3 tests/go-quality-review/score_discovery.py packet.json`:

```json
{"runs":[["A","B"],["A","C"]],"decisions":{"A":"supported","B":"supported","C":"unresolved"}}
```

The output counts verdicts by how many runs reported a cause. It also gives the average number of distinct supported causes collected at each pass count, across all orderings. In this example one pass finds 1.5 supported causes on average and a second adds 0.5. Include completed clean runs as empty lists and report incomplete runs separately. Record comparable review effort alongside the yield. Use independently known defects and repaired controls to measure misses and false alarms beyond this observed pool.

For repeat overall audits, measure progress against prior behaviors. The renderer separates fixes from reclassifications and shows defects introduced since the baseline separately from older discoveries. A letter alone cannot show a trend. The full crosswalk retains the source evidence. A first review uses the ordinary report format. Follow the [repeat-audit workflow](../../plugins/go-quality-review/skills/go-quality-report/references/repeat-audits.md) for the scope manifest, independent discovery and source rechecks.

Existing rule-based scans and line coverage can supply evidence for a repeat audit. Record the rule and scan configuration when comparing alerts, and check the assertion behind a coverage increase. [GitHub Code Quality](https://docs.github.com/en/code-security/concepts/code-quality/code-quality) is one source of both signals.

For deterministic reports, use the installed [record contract](../../plugins/go-quality-review/skills/go-quality-report/references/review-record.md):

```sh
python3 plugins/go-quality-review/skills/go-quality-report/scripts/render.py /path/to/review.json --output /path/to/report.md
python3 plugins/go-quality-review/skills/go-quality-report/scripts/render.py /path/to/review.json --topic go-security
python3 tests/go-quality-review/go-quality-report/evals/test_grade.py
```

The renderer validates the record and derives both topic and overall ledgers for the existing calculator. It does not discover findings, verify source evidence or decide semantic duplication. `test_render.py` exercises projections, malformed records, coverage states, deterministic presentation and installed-package operation; `test_reports.py` independently checks rendered Markdown. Keep runtime validation in `review_record.py`, the complete field reference in `references/review-record.md`, and the rendering implementation in `render.py`; do not restore copied templates to topic skills.

The legacy v1 inventories in [grade-calibration.json](../../tests/go-quality-review/shared/grade-calibration.json) test arithmetic separately from discovery and classification. Withhold expected grades when using them with an evaluator. The shared [source review sequence](../../plugins/go-quality-review/skills/go-quality-report/references/source-review.md) traces behavior before maintenance assessment and evidence reconciliation. Exercise it with the `file-backed-body-consumption` and `file-backed-test-consumers` cases; compare discovery, admission, topic routing and severity separately. Stable letter grades alone do not establish finding agreement. The architecture `operation-fit-*` cases check shared-operation needs, positive procedural fit and missing evidence; retain the representation and local-duplication controls when changing these judgments.

## Grading topics

### 1. Architecture and Design

- Package and API Boundaries: Do packages, public contracts, and dependencies have clear responsibilities that fit
  their actual callers? Add layers or mappings when they solve demonstrated coupling, not as a required template.
- Operations and Abstraction: Do available operations and state fit supported features, with owned invariants and limited
  caller reconstruction? Compare total caller/implementation cost; functions, types, SQL and protocols can all be suitable.
- Composition and Ownership: Are significant dependencies and resource lifetimes visible? Can callers tell who starts,
  cancels, and closes work without unnecessary constructors or global state?
- Cross-Boundary Behavior: Do errors, cancellation, and asynchronous success claims preserve the intended contract?
  Use context where operations can block or outlive a caller, not on every pure function.

### 2. Code Quality and Go Idioms

- Error Handling: Are errors checked or deliberately handled? Is added context useful, and does `%w` expose only
  causes that belong in the caller's contract?
- Readability and Go Idioms: Are names, control flow, comments, value semantics, and concurrency choices clear at
  their use sites? Does a proposed modernization fit the module's effective Go version and preserve behavior?
- Idiomatic Naming: Does the code follow standard Go naming conventions? (e.g., mixedCaps, short variable names for
  local scope, clear names for exported types, avoiding stutter like user.User).
- Mechanical Evidence: Do formatting, build, vet, or configured linter diagnostics reveal a real issue? A diagnostic
  is evidence to inspect, not an automatic grade; a preferred linter suite is not mandatory.

### 3. Observability and Resilience

- Logs and Correlation: At relevant failure boundaries, are logs useful, appropriately leveled, and correlated with
  requests or traces when the runtime supports that? Are sensitive values omitted or redacted?
- Metrics and Tracing: Can operators detect meaningful failures, latency, and saturation for this workload? Are
  metric labels bounded, and are traces propagated across relevant remote calls without unnecessary spans?
- Time Budgets and Retries: Do blocking calls respect caller cancellation and an appropriate total budget? When
  retries are justified, are they safe, bounded, and coordinated with retries already performed by other layers?
- Failure Containment: Are queues, concurrency, and downstream failures contained where overload is credible? Use
  circuit breakers or idempotency mechanisms when the actual failure mode and contract warrant them.
- Service Lifecycle: Where applicable, do probes reflect restart versus traffic-readiness decisions, and does
  shutdown drain owned work within the environment's grace budget?

### 4. Testing

- Behavior & Assertions: Do tests cover meaningful changed contracts, boundaries, and failure paths? Would a plausible
  regression fail a test? Use coverage to locate gaps, not as a stand-alone quality score.
- Test Structure: Are cases and failures easy to understand? Use table-driven subtests when they reduce repetition;
  focused standalone tests can be clearer for different behavior or setup.
- Doubles & Integration: Do fakes or mocks preserve the relevant dependency contract? Are real boundaries exercised
  where a double would hide an important behavior?
- Isolation & Concurrency: Can tests run alone and in their intended order or parallelism without leaked state or
  guessed timing? Are relevant concurrent paths exercised with race detection where feasible?
- Broader Inputs & Measurement: Where risk warrants them, do fuzz targets assert useful properties and do benchmarks
  measure the intended work accurately?

### 5. Security

- Trust Boundaries and Authorization: Does the changed code identify who controls inputs and enforce access to each
  protected action and object before use? Trace callers, middleware, and alternate entry paths.
- Injection and Unsafe Destinations: Can untrusted values change SQL, command, template, file, redirect, or outbound
  network behavior? Assess the actual sink and existing defenses, including symlinks and redirects where relevant.
- Input and Abuse Resistance: Are attacker-controlled payloads and work bounded for the workload? Do decoded values
  preserve domain and security invariants rather than rely on a particular validation library or JSON setting?
- Credentials and Sensitive Data: Are authentication, token, session, cryptographic, and browser-origin controls suited
  to the protocol? Are secrets and personal data kept out of source, logs, responses, and other unintended outputs?
- Known Vulnerabilities: For changed dependencies or toolchains, is a reported vulnerability present and reachable in
  the relevant build? Use `govulncheck` evidence where useful, while recognizing its coverage limits. CI enforcement
  belongs to Deployment and Operations.

### 6. Performance and Resource Management

- Work and Complexity: Does time and I/O scale with realistic input size, call rate, and concurrency? Are repeated
  scans, copies, round trips, or N+1 operations on a consequential path?
- Memory and GC: Are large values retained unnecessarily? Would measured hot paths benefit from preallocation,
  streaming, or reuse? Are `sync.Pool`, `GOMEMLIMIT`, and layout changes justified by workload evidence?
- Resource Lifetime: Are files, response bodies, rows, timers, goroutines, and queues released or bounded by a clear
  owner, including on early returns and cancellation?
- I/O and Pooling: Are HTTP transports and database pools reused and tuned to actual demand, capacity, and wait
  behavior rather than fixed settings?
- Contention and Measurement: Do profiles, traces, and comparative benchmarks support claimed bottlenecks or
  optimizations? Are lock, atomic, compiler, and PGO changes worth their complexity on the effective Go version?

### 7. Deployment and Operations

- Build and Release Artifacts: Does the selected Go toolchain build the intended targets, and can maintainers identify
  the source, dependencies, toolchain, and flags used to rebuild the shipped artifact? For libraries and CLIs, are
  module tags, compatibility, target platforms, and
  release packages handled where applicable?
- CI and Supply Chain: Do relevant tests, analysis, and vulnerability checks cover the shipped build? Are artifact
  identity, base-image updates, provenance, or SBOM controls present where the project's policy or risk requires them?
- Containerization and Configuration: Does the runtime image meet native-library, certificate, user, and filesystem
  needs without carrying unnecessary build tools or credentials? Are required configuration and secrets delivered and
  validated appropriately? Multi-stage and minimal images are options, not fixed requirements.
- Health and Shutdown: Where the platform uses probes, do liveness, readiness, and any needed startup checks drive the
  right restart or traffic decisions? Can the process stop receiving work and drain what it owns within the grace budget?
- Runtime and Recovery: Do memory, CPU, storage, logs, and diagnostics fit the deployment environment? Can a rollout
  be observed and recovered, including compatibility with old versions or migrations when those are involved?

### 8. Correctness and Compatibility

- Behavioral Contracts: Do supported inputs, boundary cases, and failure paths produce the promised results and
  error meanings? Trace changed behavior through its callers rather than relying on tests or names alone.
- State and Concurrency: Do partial failures, shared values, and concurrent operations preserve promised invariants
  without lost work, misleading success, or unintended mutation?
- Consumer Compatibility: Do supported Go callers, CLI users, service clients, and readers of stored data retain
  their documented behavior across the change? Assess deliberate breaks against the project's release policy and
  migration path.

### 9. Dependencies and Reproducibility

- Module Resolution: Does the committed configuration select the intended direct, transitive, test, and tool modules
  in the actual main-module, workspace, and standalone consumer contexts? Check replacements and version constraints
  against the selected graph rather than treating every indirect change as bad.
- Integrity and Availability: Can a clean checkout obtain the required modules through the configured checksum,
  private proxy, vendor, or local path mechanism? `go.sum` is a hash record, not a lockfile or universal requirement.
- Toolchain and Targets: Do supported Go versions and build targets satisfy the module and dependency minimums,
  build constraints, cgo, and native inputs? Verify what toolchain the build actually selects.
- Generated and Build Inputs: Can the stated source and generator versions reproduce needed generated code? Where
  artifact identity is promised, are flags, VCS state, paths, native toolchains, and packaging inputs controlled?
- Fresh-Checkout Evidence: Does the documented build work without hidden workspace state, warm caches, or uncommitted
  module edits? Separate dependency resolution from CI enforcement and deployment of the resulting artifact.
