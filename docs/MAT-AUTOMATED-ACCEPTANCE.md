# Automated MAT acceptance (MAT-001–024)

**Effective 2026-11-02.** This replaces earlier project-completion requirements for real-world installation, human approval/sign-off, real-user studies and live third-party accounts. Past evidence reports are historical and are not retroactive completion claims. The full MAT issue scope and substantive safety requirements remain unchanged.

## No manual or physical acceptance gate

MAT completion does **not** require a person to install the application, run a task study, approve a capability label, inspect a physical device, provide provider credentials, or attest that they used screen-reader software. Release operators and reviewers are not mandatory MAT approvers.

## Automated definition of done

1. **Actual implementation:** all objective and regression cases of the specific MAT workstream are implemented, including failures, vault ownership, cancellation, restart and recovery where applicable. Merely editing checklists, introducing fixtures or merging a partial PR is not completion.
2. **Focused behavioral proof:** new logic has failing-first tests where practical; tests run against real production helpers/native seams and independently check assertions. A mock is evidence of the simulated interface only.
3. **Integrated exact-head CI:** the full applicable test suite succeeds on the same integrated source SHA: Rust/Clippy/native contracts, TypeScript, lint, security, browser E2E, accessibility and visual comparisons, processes, artifacts and performance. A queued, failing, skipped-required or older SHA is not a pass.
4. **Hosted platforms:** use GitHub-hosted Windows/macOS/Linux runners and isolated virtual runners/CI-built artifacts for cross-platform compile and executable smoke tests. No physical installation is required. Unavailable platforms are declared as unsupported rather than silently certified.
5. **Automated task and accessibility journeys:** prove writing/recovery, Database Studio, capture→citation→publication, permission denial, offline/expired-provider and process interruption as relevant. Run keyboard/focus and accessible-name/tree tests, light/dark/RTL, 320/375/768/1024/1440-pixel viewports, 200%-equivalent zoom and deterministic screenshot checks as applicable. Automated accessibility-tree checks do not certify a real user's screen-reader experience.
6. **Provider safety:** use deterministic contract/sandbox/fixture tests for third-party provider state and authorization. No live account is required for MAT closure; **do not** claim real-service compatibility based solely on mocked integrations.
7. **Source-bound evidence:** record commit SHA, command, runner OS/architecture, inputs, exit code, failure/negative cases and check/report URLs. All declared tests must be executable, falsifiable and relevant to that workstream. A citation to another repository or an unverified test name does not establish a pass.
8. **Benchmarks and release artifacts:** where in scope, measure actual compiled product paths on reproducible 100/1k/5k/25k fixtures with cold/warm methodology, finite distributions and variance/threshold gates. Build/dissect package artifacts in CI and validate hashes, SBOM, provenance, startup and failure behavior. No manual installation or human artifact approval is required.
9. **Machine-checkable closure:** close a MAT only after its full objective and applicable rows above pass at the integrated commit. Add a compact issue-level evidence matrix and links. **No independent human sign-off is a completion prerequisite.**

## Safety and release boundaries that remain mandatory

Removing human approval **from project acceptance criteria** does **not** remove in-product user consent or authorization for destructive restore, external execution, network writes, scoped provider access, plugin/MCP grants or publication. Native authorization, vault identity, content revision, no silent overwrite, indeterminate-effect handling, privacy boundaries and immutable artifact provenance remain hard gates. Tests must exercise refusal and cancellation.

A MAT can be accepted separately from shipping a public release. Release publication itself still requires source-bound CI, immutable tags, checksums/SBOM, trust records and configured distribution/signing safeguards. Do not use automated MAT acceptance to bypass release integrity or pretend that a live integration, human usability session or release occurred.

## Status labels

- **Implementation partial:** some functionality or regression cases missing.
- **Automated verification pending:** implementation exists, but an applicable exact-head gate has not passed.
- **MAT accepted:** all objective-level automated acceptance cases are evidenced on an integrated SHA.
- **Supported product capability:** additionally complies with the capability ledger's release inclusion, security, documentation and tested compatibility contract. A MAT closure does not automatically graduate other capabilities.

## Acceptance criteria by workstream

Each row describes a behavior to verify on the revision under review. The table does not record completion.

| ID | Area | Required behavior |
| --- | --- | --- |
| MAT-001 | Restore | Distinguish cancellation before submission from a lost reply. Keep the old draft frozen until a committed restore or uncertain outcome is reconciled. |
| MAT-002 | Operation receipts | Identify the vault, operation, paths, revisions and known effects so a retry cannot repeat a committed mutation. |
| MAT-003 | Recovery inventory | Show backup, history, Canvas and conflict records without writing. Distinguish missing data from an empty inventory. |
| MAT-004 | Recovery actions | Preview the change, verify the originating vault and revision, and require consent before replacement. Test cancellation, crash and reopen. |
| MAT-005 | Mutation lifecycle | Reject duplicate submissions and stale replies. Keep committed work when a later refresh fails. |
| MAT-006 | Workspace ownership | Route each navigation and edit through a single owner. Preserve drafts across pane changes and interrupted switches. |
| MAT-007 | Markdown | Run shared fixtures across readers, renderers and exporters. Preserve frontmatter, line endings, links and non-Latin text. |
| MAT-008 | Entrypoints | Compare desktop, daemon, CLI and agent outcomes for the same vault, including errors and concurrent changes. |
| MAT-009 | Database queries | Query the entire vault and discard results when the active vault, view or query changes. |
| MAT-010 | Schema and batch edits | Validate typed fields and migrated views. Preview affected records and reject changed revisions before applying edits. |
| MAT-011 | Evidence | Retain source identity and locators through edits and exports. Flag missing sources. |
| MAT-012 | Research | Exercise capture, citation, linking and publication, including recovery when a referenced file disappears. |
| MAT-013 | Bibliography | Detect changed or duplicate citation keys and require review before rebinding references. |
| MAT-014 | Research manifests | Reproduce an export from recorded inputs and identify changed or missing dependencies. |
| MAT-015 | Connections | Report account, scope and recovery state without causing writes or exposing credentials. |
| MAT-016 | Task identity | Reject ambiguous remote ownership, including duplicates, renamed sources and claims from another vault. |
| MAT-017 | Offline use | Open, edit, save and reopen offline. On reconnect, reconcile pending writes without silent overwrite. |
| MAT-018 | Commands | Keep palette availability, shortcut behavior, Help and capability state consistent. Explain disabled actions. |
| MAT-019 | Authorization | Identify the operation and target before consent. Distinguish denial, failure, success and unknown results. |
| MAT-020 | Layout | Check keyboard navigation, focus, contrast and controls at narrow widths, in RTL and at 200% zoom. |
| MAT-021 | Process control | Use the process broker and verify cancellation before launch, timeouts, output bounds and cleanup. |
| MAT-022 | Capability status | Require evidence for the exact source revision and reject mismatched, expired or incomplete artifacts. |
| MAT-023 | Performance | Measure cold and warm runs with representative vault sizes and compare them to the published budgets. |
| MAT-024 | Platform workflows | Verify native executables, installer contents, writing, export and recovery across supported platforms. |
