# MAT-005 — Backup inventory request ordering

**Parent:** MAT-003 PR #205; primary owner `src/hooks/useVaultBackup.ts`. This PR is the first mutation-lifecycle audit slice, not MAT-005 completion.

## Reproduced risk

The effect-driven `vaultListBackups` and the explicit `listBackups` callback can overlap for the same vault and backup directory. The current ownership check verifies only (vaultId, directory). A delayed older response may replace a newer inventory, resurrecting deleted backup labels or hiding a fresh backup.

## Steps and evidence
- [x] Inspect current hook and existing native-owned backup listing contract.
- [x] Add an E2E fixture that holds the initial effect list for directory A, creates a manual backup while that read is pending, returns the newer post-create inventory, then releases the old list response. This reproduces overlapping requests in an **unchanged** vault/path; switching folders alone does not reproduce it because effect cleanup already cancels stale requests.
- [x] Add a focused source-contract test requiring ordering for both effect and explicit refresh paths.
- [ ] **RED:** execute `pnpm test:source` and focused `pnpm exec playwright test e2e/backup-list-race.spec.ts` against test-only head; capture decisive failure. Hosted check is not yet observed.
- [x] **GREEN implementation authored:** add a monotonic request-epoch guard to both list sites, invalidating older results on manual backup/list mutation; preserve existing native access checks, authorization, quarantine, and error states.
- [ ] Verify last-response-wins for success and failure; run current-head hosted source/TS/browser/Rust checks, and package/UI tests where necessary.
- [ ] Continue the rest of MAT-005 owners (editor/Canvas/database/tasks/imports/rename/providers) in separately reviewable changes.

## No new authority
The request token is renderer-only; native vault selection, backup scope and permission checks remain authoritative. No new storage, API, dependency, filesystem write or automatic destructive behavior.

## Implementation notes — request ordering
- [x] Observed RED: hosted source regression on [CI #40523633550](https://github.com/AmirrezaFarnamTaheri/Scriptor/actions/runs/40523633550) failed at `MAT-005 backup listing rejects stale same-vault, same-folder completions`: missing request epoch, independent of the existing scope check.
- [x] Added a monotonic renderer request epoch to both the effect-driven and explicit list handlers, including the failure path; older responses cannot replace newer results.
- [x] Beginning a backup/restore/delete mutation invalidates earlier reads; publishing the final post-create-and-retention inventory invalidates reads started during the mutation.
- [x] Added source-contract coverage for both request paths and mutation boundaries. No new storage, files or authorization authority.
- [ ] Exact-head hosted **green** source regression, browser race fixture, TypeScript, Rust/desktop and visual jobs are required before claiming this slice verified. Installed-client recovery and other MAT-005 owners remain open.

## Central verification
- [x] The failing-first source assertion and exact test-only CI run are recorded in [the verification ledger](../../docs/_archived/validation/VERIFICATION-2026.md#mat-005-backup-inventory-request-ordering--october-27-2026).
- [x] A second browser fixture now covers a late same-scope **error** after a successful post-create listing, complementing the stale-success case.
- [ ] Both browser paths and full current-head CI must pass; no installed or native acceptance claim is made from these mocks.

## Browser E2E selector correction
- [x] Observed failed exact-head Browser E2E on [CI #40528678913](https://github.com/AmirrezaFarnamTaheri/Scriptor/actions/runs/40528678913): both new race fixtures failed with a **Playwright strict-mode selector collision**, not an observed stale-inventory overwrite. The broad name query matched both `Backup created: …` and the real `.backup-entry` row.
- [x] Scope all current/old assertions to `.backup-entry` and preserve both post-mutation stale-success/error requirements. This checks inventory state rather than a success toast, with no production behavior changes.
- [ ] Run current-head full browser suite to confirm the selectors and actual race behavior; then reclassify evidence in `docs/VERIFICATION.md`.
