# Workspace and review safeguards

26 December 2026 · Windows · local Edge fixtures · source base `99ff815d0`

## Compact views and setup

At tablet width, open Support through the command palette. At desktop width, also verify the heart shortcut. In Explore notes, check that Discover shows the current path and one graph action. At phone width, expand all links and inspect nodes with the keyboard. The header should identify the focused note and the inspected label should stay legible above the markers.

In Persian, check seven separate agenda buttons at 320 and 390 pixels. In Help, expand Before you start and verify that the safety notice remains visible when collapsed. In Gmail, verify that disconnected users see a sign-in action, that Account contains recovery guidance and that connecting restores search.

## Search, recovery and sync

Check both vault navigation labels in German at 1024 pixels and beside the docked PDF reader. At narrow widths the Today button uses its short label. In Settings, expand backup options and verify that the selected note history shows its reported count once. Unverified sources must remain distinct from zero results.

For a read-only Calendar event, check that the comparison identifies the local change without suggesting a send. Import stays available when the event exists. Verify English publication status direction in a right-to-left workspace.

- Search a populated vault for a missing term. Check for one empty result with Clear search. Clear the query and verify the notes return.
- Simulate a lost note restore reply. Check for one alert, an unavailable preview and a disabled restore button. Confirm one native attempt. Verify that an unverified backup still blocks restore and separates its date from its name.
- Preview a resource copy and simulate a failed apply with zero receipts. Check that Apply disappears. Review changed destinations and confirm that a new plan is required. Repeat with partial and complete receipts.
- Check dark, light and contrast category buttons in the theme editor. In a narrow planner, verify localized board navigation. Scroll a long desktop calendar comparison and keep the task list visible.
- In a right-to-left workspace check the direction of English publication counts. Compare embedded and standalone panel headings and verify the dialog controls remain reachable. Check that invalid diagram source starts below its warning.

## Background engine and web capture

Enable the background engine in Advanced settings. Confirm a single Refresh status button and a Start engine button in the operations panel. Check that the connection status changes with the engine state. In a right-to-left workspace, extract an English page and verify that both the Markdown editor and text preview use left-to-right direction.

## Review across panels

- At 320 pixels, open Tools and verify formatting and customization. Widen the editor and verify pins return. With the same draft pinned, focus it from Rendered output or explicitly request separate output.
- Filter plugins for Gmail and check the matching count. Check that safe mode remains visible when active. Review an earlier export format and verify the selection changes without an export.

- Search tasks, switch to Board and return. The filter survives. Review the full vault separately before a bulk push. Change the remote list during approval and check that no create is submitted.
- Reopen a Gmail draft in the same vault. Compare sender and destination before connecting services. Verify delivery holds independently of the in-memory draft.
- Compare a pinned saved file with draft output. Confirm the file and version labels. Check that research sources are excluded from unused-file repair.
- Open database totals, expand view settings and change layout. Switch Portal categories while editing. Verify that the draft survives. Check that changing shortcuts edits one command at a time.
- Check that two writers share room identifiers but keep distinct participant identities. Inspect the last Overleaf write after reopening. Provider fixtures cannot establish remote delivery.

## Additional review scenarios

- Mix an internal lock and Markdown history with a README and TeX source. With no matching active note, expect no checked files and a blank Git message. Select both user files, type a custom message, deselect one and verify the custom text remains. A whitespace-only message cannot proceed.
- Return an empty result for a nonempty Google Tasks push. Require a fresh provider read before another review. Also exercise the case where only some remote mutations succeed and the list refresh fails.
- Lose a Gmail send receipt and reopen the same account. Verify that checking Sent is required before sending again. A different account must keep its own hold. An unscoped legacy hold remains until explicit review. Storage keys include the normalized sender address and omit recipients, subject and body.
- Open Graph after reloading an empty Help progress store. Verify the invitation belongs to Graph and stays dismissed on the next visit.

- Open MCP without a configured resource inventory. An invalid reply must leave a visible error and Rescan, suppress zero totals and keep Recipes accessible. Verify the scope label follows the current vault. Compare a populated inventory separately.

- During a held vault open, verify the editor, Inspector and footer together. Save settings to exercise reindexing after the initial scan.
- Switch workspace modes without launching a dialog. Open Diagram studio in a constrained center pane, return to writing and reopen the same draft.
- Review BibTeX collisions on both pages. Check source text on demand. Check the last Obsidian error without repeating the import.
- Inspect the Integrations privacy summary. Preview a bulk task push, cancel it and refresh a second preview. Verify zero provider writes. The calendar scope tests separately check the approved mutation batch.
- Check the latest file path above export history. Leave one simulated live writer by keyboard and the other by button. Provider and relay fixtures do not establish live service behavior.

## Regression cases

| Workflow | Expected result | Evidence |
| --- | --- | --- |
| Enter a citation below front matter, cycle Preview, Split and Source, then visit another note and return | The original lines are unchanged. No insertion follows the user to another note. | `e2e/workspace-continuity.spec.ts` |
| Collapse Problems, open Workspaces, press Escape | Focus returns to Workspaces and Problems stays closed. Escape in the expanded dock still collapses its panel. | Same suite |
| Open four notes at 1060 × 720 | The selected title is visible. This does not assert visibility in the file tree. | Same suite |
| Choose Research, Publishing and Cleanup on a note without headings | The first cards show citations, publishing and outgoing links respectively. Cleanup places Repair issues first. | Same suite and `src/lib/inspectorPresets.test.ts` |
| Search for an exact Help question, open its guide, search for nonsense | A direct answer leads to the guide. An empty result clears stale content. | Same suite and `src/lib/help/help.test.ts` |
| Approve incoming text, cancel an export, change a saved note after approval, cancel native authorization, then review a valid new copy | Import cannot authorize export. Export requires fresh review after cancellation of the preview or a changed saved note. Native cancellation records zero writes. A valid export creates a new document. | `e2e/collaboration-workflows.spec.ts` and `e2e/google-ecosystem-workflows.spec.ts` |
| Push a completed local task, receive an open task and refresh to an empty list | Only one create call. Retire the old review, show the local status and block recreation from the new review. | `e2e/google-ecosystem-workflows.spec.ts` |
| Request an assistant draft with proposals off, cancel the prompt, or change the target while waiting | Disabled and cancelled requests send nothing. Stale results never reach the proposal callback. | `src/lib/aiDraft.test.ts` with injected callbacks |

## Extended regression coverage

| Area | Behavior to preserve | Evidence |
| --- | --- | --- |
| Scheduling | Switching tasks resets the event and stale save message. Relinking leaves the old event untouched. Changing only a due date retains the original checkbox marker. Adjacent short blocks have separate hit areas. | Google ecosystem and planner workspace suites, planner unit tests |
| Google Tasks | Reveal row 13 at 375 px with a long title in row 12. Refresh reads again without creating or completing anything. Bulk review states its completion scope. | Google ecosystem suite |
| Responsive layouts | Check paired inputs at tablet width, localized dates on a narrow panel, Portal draft recovery, Git actions, top bars, plugin tabs, Graph and Canvas. | Panel reflow and visual review suites |
| Rename and file type | Editing rename inputs invalidates a preview. A renamed file retains one identity. Inbox and Database Studio exclude bibliography sources. The native writer rejects them without changing bytes. | Rename and research workspace suites, vault and indexer library tests |
| Provider lifecycle | A failed room start releases its note. Closing or retargeting a changed Overleaf review requires a decision. Cancellation retains edits. | Live writing and Overleaf suites |
| Publishing and discovery | A failed inventory read can be retried. A search reports matching and total rows. Unconfigured semantic search sends no request. The palette has one Help entry, and closing Graph retires the invitation. | Publishing eligibility, search, Help and source tests |
| Restoration | Restored files and tools wait for explicit activation. A failed activation leaves the current draft intact and exposes a named retry. | Workspace leaves suite |

## Initial verification

The final E2E build ran locally on loopback with synthetic data. The workspace, Planner and Google group passed 36 checks. The remaining group passed 126 of 127 on the first run. Edge reported `ERR_INSUFFICIENT_RESOURCES` on navigation before Canvas Help loaded. All nine Help checks passed in a single-worker rerun, including that case. All 163 distinct cases have passing results. The broader set includes editor toolbar and markup, snippets, bibliography, collaboration, Overleaf, MCP, Help, Inspector, palette and frontend regression suites.

Also passed TypeScript build checking, ESLint on changed TS and TSX, 39 targeted unit tests, 24 plain-language checks, 19 source contracts, locale key parity and the module-size check. The E2E build reported a large-chunk warning.

## Extended verification

The Windows Edge runs used synthetic vaults and provider responses. A comparison of the Playwright inventory against passing results by file and full test title found 783 distinct cases across 102 files. These ran in groups across successive builds. The final targeted runs included 16 planner and Calendar cases including local layout probes, 24 Overleaf and live writing cases, and 22 workspace, Help and reflow cases. All 30 documentation screenshot cases passed with the repository tolerances and snapshot updates disabled. Three workspace images differed under a stricter comparison. The reference images remain unchanged.

The two Rust library suites passed 150 indexer and 253 vault tests. Type checking, changed TypeScript lint, source contracts, localization parity, authorization inventory, module boundaries, CSS and frontend quality passed. The larger Node source run reported 1,367 passes, 11 failures and six skips. Six failures require a Linux host for binary review, four require Linux DEB fixtures and one requires symlink permission. The skips cover five isolated DEB checks and a POSIX directory permission check. After the last navigation edits, the focused Help, workspace and planner run passed all 48 cases. These results leave the release gate open.

## Account recovery and export

Expire both Google connections. Each account should show Needs attention and one Reconnect button with the service in its accessible name. Cancel one sign-in and check that the other account stays recoverable. In the export picker, check that PDF appears once in the offline option and that slides still identify HTML. Check the publication preview after rendering completes.

## Narrow screens and reading direction

At 375 px, change a source note before saving a database cell. Check that the warning and loaded totals remain visible with Index coverage closed. At 390 px, confirm the graph search has one label and direct links can be expanded. Check the source actions with a draft open. In a right-to-left shell, resolve a Git conflict with English Markdown and check the position of heading and list markers in both versions and the result.

## Reading load

Open the workspace without a vault. Confirm one folder explanation and one Open vault action. In Explore notes, check all three empty link filters for a single result message. In Plugins, verify that each plugin still identifies access requirements and requests confirmation before enabling.

In MCP Recipes, verify the current authorization level and all four choices remain visible. Toggle recipe descriptions with Space. Check that the selected access, tab and audit log stay unchanged. Verify that a screen reader can still retrieve each description when the compact list is active.

## Boundaries

No signed desktop build, Rust integration run, live OAuth, provider write, AI request or two-device session was exercised. The replay test uses CodeMirror. Test native editor variants and split selection before release. Task protection depends on a retained account, list and vault-specific baseline. A lost response, deleted baseline, different writer or independent bulk sync requires separate reconciliation. Docs preview shows saved Markdown, including front matter. Unsent edits remain outside that copy.

Check the saved revision grid against its weekday labels. In the Markdown cheatsheet, confirm the alert and query examples keep line breaks and math samples contain an equation.
