# Changelog

## Unreleased

## 1.5.1 — 2026-12-31

- Update the collaboration relay WebSocket dependency and lint tooling.

- Known limitation: Google sign-in and refresh require a matching Desktop OAuth client file for this build. The public installer does not include that file.

- New Drive connections request per-file access. Older documents may no longer be listed. Gmail uses one permission for mail management and sending.
- Show the Inbox filter in saved views, simplify MCP permissions and keep Git and MCP available through toolbar customization.

- Toggle bold, italic, underline and strikethrough in the focused Markdown editor. Link insertion selects the URL for replacement.
- Preserve spacing around inserted citations and handle empty AI draft responses.
- Center live task checkmarks at different zoom levels, separate toolbar labels from icons and improve right-to-left spacing.

## 1.5.0 — 2026-12-29

- Discover now opens the note graph without repeating neighboring tabs. Compact toolbars leave Support in the command palette. Gmail hides search until sign-in, and Help keeps setup details expandable.
- Dense phone graphs emphasize the selected connections. Persian agendas separate weekday labels and dates.

- Narrow vault navigation keeps note and inbox labels readable. Recovery Center groups each source with its status and count.

- MCP recipes show action names and access requirements first. Turn on descriptions for more detail. Opening a vault, checking links and managing plugins now require less reading.

- Sync comparisons describe changes without suggesting a blocked write. Publishing preserves English status punctuation in right-to-left windows.

- Note history aligns saves with the correct weekday. The Markdown cheatsheet preserves line breaks and shows usable math examples.

- Expired Google accounts show one Reconnect action. The export picker avoids repeating the format. Zotero, Gmail and deployment controls wrap with space between actions.

- Sharing and sync now requires a fresh preview after every submission. An uncertain restore shows one recovery alert. Backup dates and actions have their own rows. An empty search no longer prompts you to create your first note.

- Workspace tabs replace duplicate headings. Long calendar reviews keep tasks in reach on desktop. Board search wraps on narrow screens. Theme categories, task navigation and Google account controls use shorter localized labels.

- The desktop graph leaves room for Close beside the depth slider. Advanced settings show one localized background engine status and one set of controls. Web capture uses the direction of the captured text in the Markdown editor and preview.

- Google Docs import keeps document-specific warnings visible and groups standard text conversion limits. Git conflict previews follow the text direction of the file. Graph search and database coverage use less space on phones. Source actions wrap in narrow panes.

- Narrow editors move formatting into Tools. The inspector reuses a visible pinned draft. Source editing separates opening a file from creating one. Plugin counts follow search, and export history can restore a format for review.

- Tasks and Board share search. A fresh Google list check precedes creates. Shared sign-in displays the current connections and destinations. Gmail restores unsent text in the same window for the same vault and sender.
- General settings support search. Shortcuts edit one command at a time. Portal opens on saved items. Database results come before view settings, and diagrams retain their last valid preview.
- Publishing and exports share recent outputs. The asset cleanup review protects research sources. Live writing can copy room details without the participant identity.

- Gmail shows the sender while composing. Unconfirmed delivery blocks another send from that account until review. Legacy holds still require review.

- Git selects only an eligible active note by default and suggests messages for the selected files. Internal files appear last. Google Tasks requires a fresh list after an uncertain push. First-open Help checks the active dialog after mounting.

- The AI access summary follows the active MCP permission for this vault and device. An incomplete resource inventory offers a rescan and leaves other MCP tabs available. Settings now explains when preferences save once.

- Initial vault loading shows one status. Bibliography review puts duplicate keys first, task reviews group identical actions, and AI access uses a compact summary. Removed repeated guidance from panel headers and shortened transfer and recovery instructions.

- Workspace modes change layout without launching tools. Narrow panes give the selected tool room and keep a route back to writing. Vault loading and finished scans have distinct status messages.
- Review Google Tasks batches before approval, inspect AI access in Integrations, and page through all bibliography collisions and Obsidian errors. Overleaf is available beside the source file. Escape in a live room uses the save-and-leave flow. Completed file exports offer a copyable destination.

- Tasks opens on a weekly agenda with an optional timeline. Selecting a task restores its own schedule and event. Refreshing Google, saving locally and reviewing a transfer are separate actions. Longer Google task lists can expand.
- Narrow panels keep scheduling fields, Portal drafts, Graph and Canvas controls, Git actions, plugin tabs and navigation usable. Help follows its panel. Saved tabs name the file or tool to reopen.
- Inbox, Database Studio and front matter edits exclude non-Markdown files. Rename clears stale previews and updates tab and recent-file references.
- Settings keeps spaces while typing. Keyword search skips semantic requests without a configured provider. Publishing Studio refreshes its inventory with each plan and reports index failures.
- Overleaf asks before discarding review edits. Live writing releases the note after a failed room start. Browser sign-in waits for the app to confirm the Google connection.

- Weekly Planner shows task status on both sides of a review. After a successful create, it records the status Google returned and blocks another create if the linked task is missing.
- Editor actions run once in the active editor. Changing views or notes no longer repeats a citation, transformation or typography command.
- The active document tab stays in view. Escape closes the focused dock or menu. Inspector presets put their main tools first and keep export formats collapsed.
- Help narrows exact questions to relevant guides and clears stale results. Assistant drafting checks proposal access and identifies the note, destination and model before sending.
- Google Docs export previews the saved text, requires its own confirmation and checks the saved revision again before creating a document.

## 1.4.0 — 2026-12-14

- Publishing Studio clears stale plans after a failed refresh or folder change and brings results into view beside the review controls.
- Task lists, Planner, Kanban, editor indexing, search, plugin and MCP queries now check the originating vault. Kanban checks the displayed board revision before moving a card.
- Dropping a Markdown file no longer replaces an existing note. Image pastes retain their editor and original selection, and a delayed Obsidian folder picker cannot overwrite a newer path.
- Keyboard navigation now moves focus with selection in the dock, inspector, plugin manager, filters and tabbed panels. Saving a palette preserves unreadable data and checks for changes from another window.
- Gmail Manager uses one paginated inbox command. Removed its unused first-page wrapper.

- Overleaf review distinguishes commit bylines from individual edits and warns that Git pushes can disrupt comments and tracked changes.
- Changing the Drive, Docs or Overleaf check interval updates active watches in other windows sharing the same browser storage. Pending checks keep their elapsed time across system clock changes.
- Reader waits for the PDF or EPUB frame to load before transferring document bytes, avoiding a second read during startup.
- Blocked preference storage no longer interrupts startup or prevents dismissing the tour. Diagnostics and AI default to off when their preferences cannot be read.
- Note reads now pass the originating vault through navigation, conflict checks, Git comparisons, previews, Planner, publishing, templates and database views. This protects same-named notes during vault switches.

- Changing the project in Overleaf Free now keeps the saved Git link visible when it is syncing. Stop that watch before importing a draft to prevent sharing it with the wrong project.

- The Overleaf panel can open the free live editor, copy saved source and bring pasted changes back as an unsaved draft. Automatic file sync still requires Git access.

- Portal snippets, sticky notes, tasks and scratchpad drafts now use separate local caches for each vault. Creating a note preserves edits made while the note was being saved.
- Portal shortcuts respect extra modifiers. Desktop copy falls back to the native clipboard when the browser blocks clipboard access.

- Drive keeps failed revisions available for review and discards late reads when you hide the window. A delayed Docs check can no longer replace a newer manual review. Unconfirmed paragraph writes require a fresh review before retrying.
- Google sign-in blocks competing account changes. Overleaf releases a new watch when the initial read fails.

- The graph now saves custom depths and fits phone screens. Saved searches and collections keep local drafts separate by vault. Shared preset writes detect changed or deleted files.

- Connect external MCP clients from Plugins → AI agents. Eight tools read saved vault data. Switching access off blocks subsequent calls. Plugin tools follow the same vault permissions as their commands.
- Drafts stay with their original vault and revision. Failed approvals appear in the audit trail.
- Overleaf background sync pauses for unreviewed disk changes. Calendar stops polling after authorization expires. Drive and Docs respect a pause after repeated failures when the window regains focus.

- Write together in an authenticated Scriptor relay room with live Markdown, remote selections, and a timestamped activity list. Room setup and writer registration are available to relay operators.
- Overleaf pushes accept an optional public byline per project. The default remains Scriptor.

- Drive auto-sync follows new revisions in folders with more than 100 entries and preserves older pages during review.
- Drive, Docs and Overleaf can check for saved changes every second to every five minutes. Each starts at 10 seconds. Recent activity shows saved updates and available attribution. Unchanged Overleaf projects skip repeat downloads.
- Co-authors can add a paragraph to a shared Google Docs tab. A newer revision requires another review and keeps the proposed paragraph in the open panel.
- Tasks can load beyond 500 results. Clearing a due date is now distinct from leaving it unchanged.
- Portal copies pinned text in one operation and reports clipboard errors. Shifted number shortcuts use the number row.
- Google Docs text imports leave Drive revision history intact. Changing reviewed text clears approval.
- Export & publish can save a TextPack with images. Failed exports preserve the previous archive.
- Canvas checks template availability with the native engine. Daemon settings can reload the vault configuration.
- Overleaf keeps review drafts across failed shares and forgets automatic sync permission when a link is removed.
- Collaboration rooms accept complete multi-frame seeds atomically. New edits reserve all seed sequences.
- Removed superseded audits, task plans, historical screenshots and obsolete translations. Current verification criteria live in the acceptance guide.

### Collaboration

- Ordinary saves, deletes and renames respect a live writer across processes. Exact projection retries recover a lost success reply.
- Relay connections stop during authentication and stalled writes. A role change reaches an already connected peer.

- Editor commands respect pending live writes. Replacing an emoji now keeps the entire character intact.
- Revoking a relay member removes their registered keys. Shutdown also closes unfinished TLS connections.

- Relay startup now rejects linked SQLite files and checks Unix mode bits only on POSIX. Windows operators must restrict access through ACLs.

- Drive and Overleaf now wait for opt-in before automatic transfers. Re-enable Overleaf sync for each local file because older preferences identified only the remote file.

- Drive now uses one upload path for automatic and manual sharing. An older response cannot clear a different pending revision already in storage.
- Keep the local note without uploading or saving a proposed merge. Reopen the incoming revision from the list when needed.
- Google sign-in waits for browser callbacks off the desktop dispatcher. Drive, Gmail and Calendar validate returned identities consistently.
- Drive and Overleaf stop automatic work when the browser denies access to saved preferences.

### Fixed

- Agent access stays off during vault switches until the new vault’s permissions load.

- Google Tasks recognizes ownership markers in Windows notes and stops before writing when claims conflict.
- On small screens, Overleaf checkboxes stay beside their labels.

- Settings now directs writers to plugin permissions when Gmail Manager is disabled.
- Pandoc exports to Typst use a bundled font when the profile leaves the main font blank.

- A daemon vault switch and an active vault-scoped request now exclude each other. A conflicting request returns a retryable `rpc.vault_busy` error before dispatch. Ping remains available.

- Tag, section and block rewrites require a fresh dry run for the current inputs. Editing the form or closing the dialog invalidates outstanding previews.
- The outline recognizes Windows line endings and skips headings inside fenced examples.
- Collaboration replay respects the desktop frame limit after base64 encoding and continues through short pages. Slow consumers have time to drain the bounded inbox.
- Large Git worktrees can return up to 16 MiB of status output. The indexer retains frontmatter tags and distinguishes Markdown links from tasks.
- Editor table actions use the selected cell. Translations preserve literal replacement text, including dollar signs.


### Security
- The agent (MCP) access level is now a per-user setting instead of a vault setting, so a cloned vault cannot grant AI agents access; any level stored in a vault's config is ignored and the level starts at read-only until you change it. The unused duplicate permission enum in the vault crate was removed.
- The background daemon now rejects vault-scoped requests whose caller did not name the open vault, or named another one, so a second window or CLI opening a different vault can no longer redirect a first client's saves or index operations (F-REL-03). Bundled clients attach the vault id automatically.
- Plugin and capability choices are now stored per user (in your app data folder, keyed by vault path) instead of inside the vault, so a cloned vault can no longer arrive with optional integrations switched on. Capabilities a vault had disabled stay disabled; previously enabled optional integrations must be re-enabled once (F-SEC-07).
- Starting Google Calendar/Drive/Gmail connection flows is limited to 3 per minute per service; extra attempts get a "try again" message (F-SEC-06).
- Authorization grants, canvas documents and annotation selectors now reject unknown fields instead of silently ignoring them (F-ENG-03, first batch).
- `cargo deny` now rejects wildcard (`*`) registry dependency requirements; application crates are marked `publish = false` so workspace path dependencies stay exempt (F-OPS-03).

- Export profiles may set only presentation `--metadata`/`--variable` keys (title, author, lang, fontsize, geometry, theme and similar); keys that name files, URLs or raw markup (`bibliography`, `csl`, `header-includes`, `css`, …) and any backslash value are rejected. Profiles using other keys now fail with a disallowed-argument error.
- TextBundle export accepts only an absolute `.textpack` destination in an existing folder and never follows or replaces a symbolic link, directory or other file type.
- Audit-log CSV export quotes every field and neutralizes spreadsheet formula prefixes (`=`, `+`, `-`, `@`, tab, carriage return). Consumers that split rows on bare commas must use a CSV parser.
- Git commands run with `core.fsmonitor` and `core.untrackedCache` forced off, so a repository's own configuration cannot launch a program during `git status`. Users who relied on fsmonitor for very large repositories lose that speed-up inside Scriptor.
- One-shot code execution grants are bound to the language and a digest of the exact code, not the language name alone.
- The Ollama semantic-search endpoint must be a loopback address without credentials, and embedding clients no longer follow redirects.
- Source files cannot be created inside Windows Startup or macOS LaunchAgents/LaunchDaemons folders.
- Executable lookup skips relative and empty `PATH` entries; the background daemon's socket directory is created owner-only.
- CI checkouts in jobs that never push set `persist-credentials: false`.
- TextBundle export opens the archive without following a link at the final path component (and rejects non-regular files before truncating), closing the window between destination validation and write.
- Embedding clients reject redirect responses instead of decoding them, and process-tree termination calls `kill`/`taskkill` by absolute path rather than through `PATH`.

### Improved

- Removed the remaining duplicate agent switches: the Store "MCP" tab, the "MCP runtime" feature toggle, the status-bar MCP badge and the "Hibernate MCP subsystem" command. If you had paused MCP, agent access is set to Off once so nothing turns back on.
- AI agent access has a single switch, the access level. The separate "Model Context Protocol (MCP)" plugin card is gone, and choosing a level other than Off clears any disable left by the old card. Plugin errors no longer claim a setting belongs to the current vault.
- Website publishing now has one home, the Publishing studio. Export & publish handles files and links to the studio, which remembers your site folder per vault. The separate "Publish Starlight site" command is gone; search for "Publishing studio" or "website" instead.
- AI agent access settings use plain wording and say correctly that the level applies to every vault on this device. The top bar shows "AI agents: <level>".

- AI draft proposals use a configurable model name (Settings → AI, default `gpt-4o-mini`) instead of always sending `gpt-4o-mini`; names are limited to letters, digits and `- _ . : / @`.

### Fixed

- Starting the background daemon waits for it to answer (up to 10 s) instead of sleeping a fixed 2 s, and a failed `scriptor://` deep-link registration no longer aborts startup.

### Fixed

- Keep accent, link, status and focus-outline colours at 4.5:1 in every palette under both light and dark appearance. A fresh install on a light OS (default palette, system appearance) showed teal text and focus rings at 1.7:1; each palette now has per-appearance accent values with the same hue. The runtime error banner is no longer near-white text on a near-white box in dark appearance.
- Bound process-broker output draining after a direct child exits; terminate descendants that keep inherited stdout/stderr pipes open and report a distinct output-drain failure instead of waiting for the executable deadline.

### Fixed

- Route Mermaid and PlantUML renderer execution through the shared native process broker with bounded output capture and process-tree timeout handling; remove direct diagram process launches and their temporary inventory exceptions.

### In progress — MAT maturation foundations

- Make native mutation reply loss distinguishable from confirmed commit/rollback in renderer-observed operation receipts; preserve vault-scoped backup receipt semantics.
- Show a read-only Recovery Center summary without implying that uninspected Canvas or conflict sources are empty, or that an unverified backup is restorable.
- Introduce bounded native indexed-view pages and candidate navigation; keep client-filtered results non-authoritative for whole-vault counts.
- Expose next steps after reviewed capture, save a vault-owned UUID in its Markdown frontmatter for future evidence linking, and preserve an explicit warning if creation was acknowledged but index refresh failed.


### Improved

- Validate actual Gregorian UTC benchmark dates instead of accepting impossible dates normalized by JavaScript, while preserving fractional timestamp precision.

- Inspect vault-owned Canvas template undo checkpoints through a bounded, read-only native Recovery Center inventory. Corrupt, overlarge, symlinked or foreign-vault evidence stays unverified; verified checkpoints link back to Canvas without restoring files or changing native consent.


- Replace MAT project-completion requirements for physical installation, live accounts and human sign-off with exact-head automated native/browser/accessibility/platform/artifact evidence, preserving user authorization and release integrity.

- Preview incoming local BibTeX citation keys against the currently indexed bibliography before a create-only import. Block duplicate or malformed key structures and collisions with existing keys without changing authored manuscript citations or bypassing native destination protection.

- Reveal older retained backups progressively in sets of ten instead of hiding every backup beyond the first ten. Paging or changing destinations discards outstanding Restore/Delete approval, and the native backup order remains unchanged.

- Offer a safe path from Backup settings to the current note's existing revision history. Disallow the navigation when no note is selected, Settings has unsaved changes, or the vault is paused for restore recovery; opening history performs no mutation.

- Explain the latest restore attempt in Backup settings using vault-scoped, session-only read-only receipt evidence. Preserve clear distinctions between confirmed rollback, completed replacement, incomplete recovery and lost native replies; this is not a persisted recovery inventory or a new restore authority.

- Do not classify a native `recovery-required` restore as a completed commit in operation receipts. Distinguish an unreconciled journal from a durable `committed-needs-reopen` result, and refuse impossible post-commit refresh evidence before it can generate a false completion claim.

- Reject unrecognized restore-operation receipt evidence variants instead of silently returning no receipt, so a malformed proof cannot disappear from the renderer's observed mutation record.

- Introduce read-only, vault-scoped restore operation receipts with explicit native confirmation, uncertain effects, retry safety and reopen requirements; retain unknown paths and revisions as unknown rather than inventing native evidence. The receipts are an internal foundation for future recovery UI, not an expanded restore authority.

### Fixed

- Reject control/bidirectional-spoofed and nonportable source, manuscript, and citation identities before asserting read-only research provenance readiness.
- Reject nonportable Windows device/trailing-space filename aliases and control/bidirectional-spoofing characters in read-only research manifest and observed read-receipt paths.
- Refuse malformed Google Drive/Gmail account identities at credential and OAuth boundaries; do not present unverified credentials as connected or persist their public client ID.
- Treat inconsistent backup inventory verification counts as unverified rather than implying verified-empty snapshots or enabling restore review.
- Keep read-only Recovery Center counts and restore navigation unverified when a native inventory returns an unknown or missing inspection state instead of an explicit ready result.
- Keep the Command Palette open and show an accessible localized denial when a stale plugin action loses permission, while preserving native authority.
- Reject malformed or cross-vault research trace identities, unsafe relative paths, and contradictory capture/export review flags before suggesting publication.
- Bind successful GitHub Actions capability evidence to each passing job's exact run ID and attempt; stale or unrelated job steps never certify support.

- Reject stale GitHub Actions attempt links in capability evidence when a later rerun succeeds, and disallow ambiguous workflow proof URL suffixes.


- Refuse HTTP redirects for bearer-authenticated GitHub Actions workflow metadata so untrusted destinations cannot receive capability-verification credentials.

- Hold Canvas saves after a native save response is lost or rejected after submission; block same-vault queued, debounce, flush, and teardown replays until vault reopening and inspection, without blocking another vault.

- Reject malformed-but-falsy formulas and array-shaped layout/filter fields in saved Database Studio views, and prevent calculated columns from reading inherited JavaScript prototype properties as user metadata.

- Reject case- or Unicode-equivalent native read-evidence aliases and overlapping file paths before presenting a research manifest as source-verified.

- Preserve indeterminate backup-deletion retry and retention holds across common Windows drive/UNC path aliases (case, slash, dot segments and Unicode normalization), without merging distinct POSIX or vault owners.

- Reuse a single immutable vault-path resolver across read-only lint and lint-fix instead of rebuilding the entire index for every wikilink; guard the 5k-linked-note performance path and preserve ambiguous/hand-authored reference behavior.

- Distinguish denied, acknowledged and lost-reply manual or automatic-retention backup deletions at the native submission boundary; hold unconfirmed deletions by vault/destination, pause blind retention retries, and explain restart/reinspection before further cleanup.

- Treat unknown or future Database Studio query-coverage statuses as unverified instead of reporting an authoritative full-vault match count or complete aggregates.

- Reject research project manifests whose input or output paths overlap as filesystem ancestors/descendants, not just exact duplicates, before presenting reproducibility evidence.

- Require explicit review before Google Tasks mirroring when an orphaned legacy, unscoped provider ownership marker shares a normalized title with a new local task identity after a note move; foreign-vault scoped markers remain distinct.

- Correct Windows daemon/process liveness checks for an exited child whose exit code is 259 (the Win32 STILL_ACTIVE sentinel), using a zero-timeout handle wait and hosted Windows regression coverage.

- Recheck plugin command permission at palette invocation, so a command displayed before access was revoked cannot dispatch a stale plugin action.

- Show guided MCP recipes only for tools actually registered in the current permission-scoped server; withhold active-note recipes when no note is open, guard against late availability changes, and explain empty recipe availability in English, German and Persian.

- Preserve fractional-millisecond scan, FTS5 search and optional Tantivy benchmark samples instead of truncating short operations to false `0 ms` results. Add source-bound hosted native warm measurements on Windows, macOS and Linux; keep cold-cache, startup, editor, memory and packaged acceptance explicitly unverified.


- Reject benchmark evidence repetitions that share the same UTC start instant despite distinct IDs or equivalent timestamp precision, rather than incorrectly counting them as independent runs.

- Fix RUSTSEC-2026-0433 by raising all direct Rust Markdown parser constraints and the verified locked `pulldown-cmark` checksum from 0.13.5 to patched 0.13.6. Prevent quadratic parsing of nested image wikilinks without removing `ENABLE_WIKILINKS`, weakening cargo-deny, or introducing new dependencies.

- Reject MAT capability-graduation evidence links that point to GitHub Actions runs outside the Scriptor repository. A source SHA string alone is insufficient; automated verification of CI runs, artifacts, permission/privacy tests and source provenance remains mandatory.

- Show reconnect-required status and native recovery explanations when Google Drive/Docs, Calendar/Tasks or Gmail authorization expires. Distinguish absent first-time credentials from expired ones, clear unverified account identity and expired Calendar caches across all mounted consumers, invalidate late provider task replies, and keep independent provider credentials and permissions unchanged.

- Reject already-cancelled external process requests before executable lookup or spawn, including direct broker spawns; preserve existing policy errors and post-launch process-tree cancellation.

- Bind Note History timeline and current-note comparison reads to the initiating vault, including the final restore preflight. A delayed read from vault A cannot silently display vault B's same relative path; displayed revision, preview and error states are scoped to vault identity.

- Reject a destructive Note History restore when the retained revision bytes have changed since review: require the timeline's content hash at native admission and verify the re-read source before writing the destination note, without weakening vault or destination-hash checks.

- Reject Note History revision restores when a vault switch changes the active vault after the operation was initiated; pass the originating vault ID through the renderer bridge and validate it before native authorization or filesystem reads, and scope revision previews to that vault.

- Provide a reviewed, non-destructive note-history recovery option that saves a retained revision to a different Markdown path using the native atomic create-only precondition; source and existing destination notes are never replaced.

- Prevent delayed Git commit, pull and push failures from overwriting the error state of a different active vault, without dropping operation audit entries.

- Keep Git commit, pull and push completions from refreshing a different vault, including after navigating away and back; preserve authoritative native results while excluding stale UI refreshes.

- Prevent overlapping workspace Git commits, pulls and pushes before React renders a busy state, and retain a truthful busy indicator while navigating between vaults during an active native Git mutation.

- Bind Obsidian import authorization and native write admission to the vault that opened the dialog; reject empty or changed vault identity before import, even if approval was delayed.

- Ignore a late Obsidian source-folder picker result after its import dialog closes, rather than triggering validation or updating an unmounted dialog.

- Keep Obsidian import single-flight across same-vault dialog reopen until the original native request settles, and invalidate stale dialog responses during React commit-phase cleanup.

- Prevent duplicate Obsidian import submissions before React rerenders; late import responses from closed dialogs no longer update another workspace, while an explicit retry remains available after failure.

- Fail closed before Google Tasks mirroring when local identities, provider record IDs, current-vault markers or migratable legacy markers are duplicated or ambiguous. Reject malformed owners, multiple local tasks on one remote record and provider tasks claimed by different vaults before approving any create/update/completion; display a review-required explanation instead of guessing ownership.

- Require review when an orphaned same-vault Google Task has a case-only or canonically equivalent Unicode title after a note move/rename, rather than silently completing the old provider task and creating a new one.

- In Database Studio, invalidate rows, totals and edit authority when the query, filters, columns or vault change, and ignore late prior-scope queries; presentation-only layout and view-name changes preserve loaded results.

- Keep Saved Views search results attached to their originating vault and filter, discarding late manual and automatic query responses instead of showing stale results after edits or vault switches.

- Bind daemon Git status RPC and Invoke reads to the originating vault identity; desktop, CLI and TUI now forward the identity returned by `OpenVault` so a concurrent vault switch cannot silently redirect a pending status request.

- Bind Git status reads to the originating vault at the controller, renderer bridge and native Tauri boundary, including headless daemon-backed reads; reject missing or stale vault IDs before returning status for the wrong workspace.

- Reject daemon Git commits with a missing or stale originating-vault ID before acquiring a native GitQueue, both through the regular command gateway and the transport's outside-lock execution path.

- Keep Health Dashboard open until the existing workspace leaf/editor approves note navigation, preserving the initiating panel on refused dirty-note transitions and reporting native read failures without silently dismissing the panel.

- Keep explicit Canvas save completion tied to the originating vault and document revision; newer unsaved edits remain separately flushable. This is combined with same-vault Canvas board-inventory request ordering, without changing the native writer or authorization.

- Keep the Canvas board list current when two reads finish out of order in the same vault; the existing operation guard now prevents an older list response from replacing a newer post-save inventory.

- Reconcile backup listings with a read-only scoped refresh after denied/failed backup creation, keeping the original error visible without automatically retrying the write.

- Prevent stale same-vault backup-list results or errors from replacing newer inventory after manual backup, deletion or restore; responses now honor request ordering as well as vault/destination identity.

- Disable Restore for backup copies that fail native integrity verification, with a clear explanation; reviewed Delete remains available for cleanup.

- Require pending Restore/Delete confirmations to match the current vault, backup destination and backup name; clear outdated approvals rather than applying them to an identically named backup elsewhere.

- Keep paused drafts safe when a backup restore outcome is unknown: closing requires explicit discard approval for unsaved edits, never flushes those edits over restored files, and blocks vault switching with restart instructions until recovery.

- Reject malformed or unrecognized native restore results as indeterminate, keeping the previous editor draft frozen until the vault can be reopened. Typed Tauri invocation responses are now validated after submission, with failing-first regression coverage.

- Keep editor drafts paused if a native backup-restore reply is lost after submission. Distinguish pre-submission authorization rejection from an indeterminate transaction outcome, preserve native terminal statuses, and quarantine repeated backup/restore/delete actions for every affected vault until Scriptor is restarted and the vault reopened.

- Make Vault search keyboard access select the mobile Vault pane and expand a collapsed desktop Vault sidebar before moving focus, from both the command palette and the global shortcut.

- Exclude the collapsed desktop Vault sidebar from keyboard focus instead of only making it transparent; keep the independently selected mobile Vault pane accessible and restore palette-to-search focus when the rail reopens.

- Make the command palette's **Focus vault search** action reveal the Vault sidebar when needed and move keyboard focus after the palette closes, instead of losing focus to the still-active modal trap.

- Hide note-search results in the command palette unless the current surface can actually open a note, rather than offering a selectable result that merely closes the palette.

- Hide command palette actions when their optional launcher is unavailable, when there is no active note to organize, or when no closed tab can be reopened. Preserve available commands and their native permission boundaries.

- Make Database Studio metadata edits read-only when the source-editor mutation coordinator is absent. Never bypass an unsaved editor draft with a direct frontmatter write; retain note viewing and guarded coordinated edits.

- Refuse source attachment symlinks and nested destination symlink escapes on Obsidian import; stage complete files and publish using create-only hard links, retaining existing attachments and cleaning up staging files after collisions.
- Reject Obsidian imports when the destination vault is inside the source folder, preventing recursive discovery of files created by the importer itself.

- Preserve existing destination Markdown notes during Obsidian imports and repeat imports: use the vault writer's atomic create-only precondition, report path collisions as skips, and never silently overwrite local edits.

- Keep daemon event subscriptions working with the updated `interprocess` crate by polling nonblocking socket disconnects in the existing event loop instead of using deprecated stream halves and a detached reader thread.

- Upgrade `pulldown-cmark` to 0.13.5 across the Rust workspace to resolve RUSTSEC-2026-0414, which could exponentially expand parser events for crafted empty-display wikilinks when the wikilink option is enabled. Keep the feature configuration and dependencies unchanged.

- Reject desktop Git commits whose initiating vault no longer matches the native active session, including missing vault IDs. Bind the renderer request to its originating vault before entering GitQueue rather than committing against a newly selected vault.

- Upgrade `webpki-roots` and `webpki-root-certs` to 1.0.10 and `rustls-webpki` to 0.103.16 to fix RUSTSEC-2026-0381, RUSTSEC-2026-0382 and RUSTSEC-2026-0383, which affected the bundled root certificates by trusting distrusted emSign intermediates and by accepting certificate paths through distrusted intermediates.

- Apply the native `(?i)` case-insensitive directive without depending on runtime-specific regular-expression features, so a path filter using the directive matches the same notes on every supported runtime instead of silently dropping them on the ones that lack the scoped flag form.

- Keep the release version and scheduled-backup contract tests usable on Windows checkouts: spawn fixture entry points from a plain temporary path so a device-path `TEMP` cannot break them, and accept either line ending in the source-shape assertions.

- Keep Database Studio filter and cell editing consistent with the native view evaluator: pass `path matches` patterns through as regular expressions, compare tags case-insensitively with an optional leading `#`, and write edited cells as YAML scalars so text such as `2026` keeps its type instead of becoming a number. Read YAML numbers in the exponent form so a written number does not come back as text, mirror the native regular-expression dialect so a pattern the native engine rejects falls back the same way, and leave the conditions the native query already applied to the native query.
- Ignore the gitignored `artifacts/` scratch tree in ESLint, keep the release signing fixtures usable under a Windows device-path `TEMP`, and let the plugin Rust gate resolve its references from the workspace manifests when the Rust toolchain is absent instead of failing with a spawn error.

## 1.3.4 — 2026-11-07

### Fixed

- Prevent stale editor and automated multi-note rewrites from overwriting newer vault content with compare-and-swap checks; web clipping creates notes only when the destination is absent.
- Validate Gmail send receipts and block blind duplicate sends when the provider response is ambiguous, retaining the compose draft and a persistent Gmail Sent review hold across reloads.
- Repair responsive editor toolbar discoverability, editable Markdown preview affordances, accessibility and RTL behavior, and graph, history, resource synchronization, and quick-capture presentation issues.

### Improved

- Consolidate the writing workspace's three header bands into two, preserving keyboard-reachable Workspaces navigation, scrolling tabs, mobile layouts and editor tools.
- Validate the combined responsive and compact-header changes with isolated cross-PR browser, mobile, accessibility and visual regression coverage.

### Fixed

- Preserve reviewed note-history revisions across vault switching, authorization delays, concurrent writes and unsaved editor drafts. Reject stale or changed recovery inputs without overwriting newer notes.
- Reject direct daemon requests for desktop-authorized destructive or external operations, including retained-history restoration.
- Reject pre-cancelled external-process launches before executable lookup or spawn, and retain independent bounded stdout/stderr handling.
- Require source-bound release-quality checks before creating an immutable release tag; refuse a conflicting prior tag rather than moving it.

- Fail closed when malformed native restore receipts cannot establish a confirmed outcome, and prohibit blind history-restore retry after native submission with a missing response.
- Terminate export and diagram subprocess descendants on cancellation and timeout while retaining native child-reaping tests.
- Patch pulldown-cmark to 0.13.6 for RUSTSEC-2026-0433 without allowing a vulnerability exception.

### Improved

- Integrate read-only recovery, mutation-outcome, Database Studio candidate-coverage and research provenance foundations without granting new mutation authority.
- Add versioned research manifest and capability-graduation evidence review; support claims, automated artifact acceptance and actual live-provider compatibility remain distinct.
- Add a source-bound, repeatable cold/warm scan/search benchmark evidence validator that rejects repeated UTC start timestamps; completeness does not establish performance targets.
- Update supported dependency graph to the reviewed Wasmtime 50 and npm minor/patch versions.

**Release verification:** Source-version preparation alone does not establish publication, native signing, full MAT acceptance or live-provider compatibility. Consult the immutable release artifacts, checksums, trust evidence and exact-commit quality report for the published build.

## 1.3.3 — 2026-10-20

### Fixed

- Release the previously merged Scriptor fixes under a new immutable version, instead of reusing the existing v1.3.2 tag that references an older commit.
- Include the publisher-configured Google Desktop OAuth client in distributable builds without requiring users to enter a client ID; preserve release-quality test isolation and clear behavior for builds without a registered client.
- Correct collaboration error assertions, command replay after document reload, and narrow German vault navigation overflow.
- Let the release kickoff follow canonical VERSION and exact-commit CI rather than requiring a hard-coded version.

## 1.3.2 — 2026-10-20

### Added

- Expose the existing permission-aware Plugins workspace directly from the desktop top bar and mobile navigation, without requiring command-palette discovery.
- Allow production builds to carry Scriptor's public Google Desktop OAuth client identity, while retaining advanced development overrides and independent Google service permissions.

### Improved

- Start Gmail's native Google sign-in directly from the disconnected inbox when configured, without asking ordinary users for OAuth client IDs; keep installers publishable without publisher Google OAuth registration, while clearly marking Google connection unavailable in such builds.
- Keep tablet vault destinations on compact rows, prioritize editor typography above advanced appearance effects, and clarify Overleaf's individual-file review workflow and legacy read-only Google Docs revision records.
- Document Google provider setup and limitations, screenshots reviewed and follow-up UX priorities, with regression coverage for the revised entry points.
- Simplify first-use copy across settings, recovery, history, sync, exports, task planning, note repair, boards, collections and saved searches; keep advanced diagnostics available behind disclosure and update related tests.
- Require explicit review before replacing local notes with an outside disk edit (or overwriting the outside edit), using one shared recovery flow in the editor and diagnostics panel.
- Clarify current versus incoming Git conflict versions while retaining manual choice and merge confirmation.
- Prevent duplicate snippet names, allow whole-field renaming, warn before losing unsaved catalog edits, and confirm restore/delete of the selected backup.
- Automatically check chosen Obsidian source folders before importing and simplify everyday copy in file browsing, collections, article capture, examples, reports and background search.
- Expand the screenshot-grounded cross-module audit and cover critical workflows with source and browser regression checks.

## 1.3.1 — 2026-10-15

### Fixed

- Route note-opening actions from Canvas, tasks, graphs, bibliography, and the portal through workspace composition, including when the requested document is already active behind a primary tool pane; preserve explicit editor reload after MCP writes.
- Scope backup inventories to both vault ID and selected backup destination; discard delayed responses from an old directory and distinguish unreadable backup locations from genuinely empty inventories.
- Stabilize the empty backup snapshot to keep React Hook dependencies and strict lint deterministic.

- Bind asynchronous note organization and creation to their originating vault generation so a switch cannot redirect post-write indexing, note navigation, or UI feedback; enforce the native expected-vault check for organization writes.
- Keep scheduled backups alive outside the Settings dialog by moving ownership into the persistent vault workspace. Restrict automatic external-backup retention to the current vault fingerprint, even when multiple vaults share a disaster-recovery destination.
- Bound scheduled backup intervals and retention to finite supported limits; serialize backup, restore and delete actions and discard stale backup results on vault changes. Restore stored preferences safely when browser storage is unavailable or blocked.
- Preserve generated asset-note links for source files containing URL-reserved filename characters by encoding each vault-relative path segment.

- Render side-note previews with the shared Markdown typography and current in-memory draft for the active note, while preserving vault-scoped disk reads for inactive notes.
- Match virtualized vault row geometry to mobile touch targets even when overscan rows are outside the viewport; expose recent-note file paths for disambiguation.

- Contain the Scriptor shell within the effective viewport, scrolling the vault navigation independently with its utility footer kept in view. Avoid duplicating note tab strips when workspace leaves contain only notes, while retaining tool-leaf navigation.
- In editable Preview and Split surfaces, collapse YAML frontmatter into a revealable Properties control and render standard GFM task markers as editable checkbox controls. Keep extended Scriptor task markers intact and retain source-edit synchronization.
- Add browser regression coverage for dock scroll ownership, duplicate note tabs and editable preview properties/tasks.

## 1.3.0 — 2026-10-13

- Give the sticky mobile editor mode control and reader annotation dialog opaque themed bases so underlying icons and prose cannot show through them.
- Apply opaque themed bases to Canvas table headings and the output dock header, with rendered alpha checks for the shared sticky-surface pattern.
- Bound shared modal surfaces to the effective viewport under app zoom, keeping headers and history restoration actions reachable at 200%.

### Added

- Capture paired viewport/detail evidence for populated Google, source, Overleaf, runtime, media, semantic and customizable workspace states on hosted workers, with coherent guides in all six documentation languages.
- Complete the five existing Google integration setup flows: shared public desktop client configuration, independent Drive/Docs, Calendar/Tasks and Gmail connections, discoverable calendars, task lists, folders and Docs, persisted collaboration bindings, and paginated Gmail browsing. Provider changes retain native approval and reviewed imports.
- Make workspace shortcuts optional and persistent: compact writing defaults, add/remove and pin-to-row or overflow placement, reordering, custom names, widths and text sizes, with a palette route to restore a hidden row.
- Add workspace accessibility audits across light/dark appearance and desktop/narrow RTL layouts, with downloadable violation details. Run full verification on hosted GitHub workers, including draft PRs.

### Fixed

- Give module error and progress feedback consistent panel insets, readable padding and narrow RTL wrapping; wait for an open vault before exercising consented module transitions.

- Canonicalize provider URLs before adding them to Markdown, wrap link destinations explicitly, and escape external calendar titles and locations to prevent injected Markdown structure.
- Preserve readable CodeMirror wikilinks when light palette accents are used with dark editor appearance. Add browser contrast coverage for the mixed appearance.

- Preserve live canvas edits against late board-list hydration, board reads, and vault transitions; keep failed new-board creations from displacing the current document and disable duplicate creation requests. Treat a failed derived-list refresh as a warning after a successful canvas write, scope selection to the active board, and replace internal save filenames in status text with clear confirmation. Add deterministic regression coverage and a canvas E2E regression for selection ownership.

- Defer initial toolbar-menu focus until the activating key's focus-restoration microtasks finish, while preserving visible-item retries and user navigation; include dispatch-order regressions in hosted workflow review.
- Keep Gmail and shortcut-storage errors readable in themed surfaces, retaining a red severity marker with hosted contrast checks; reject citation-like suffixes following supplementary Unicode letters.
- Match planner review, semantic inspector and restored-workspace buttons to themed controls; keep compact timed-event text within its block and distinguish Gmail provider failures from empty results.
- Give Overleaf source review a padded, bounded scrolling body and a persistent close header; capture screenshot detail from the asserted state anchor rather than scrolling back to a panel introduction.
- Isolate Gmail message content from the interface direction and align frontend citation token boundaries with the native indexer so email addresses and URL handles do not produce false citation warnings.
- Make positioned toolbar portals explicitly visible before acquiring keyboard focus, preserve provider error causes, and keep screenshot state anchors fully inside the visible scrollport.
- Preserve the current workspace during delayed startup path resolution and distinguish unavailable recent-vault opening from success before selecting the default vault. Restore command-palette focus to its originating control and retain modal text-field shortcut ownership.
- Guard Google account changes and delayed imports across vault replacement, preserve independent credentials when disconnecting, reject incomplete or cyclic provider listings, support discovered shared-drive resources consistently, and validate Tasks character limits before batch writes. Parse Gmail's actual `mimeType` payload and render imported message text literally.
- Restrict interface SVG sizing to icons so Mermaid diagrams and mathematical glyphs retain their intended geometry. Reflow tag browsing at the available pane width, with populated tag-action and readable-diagram regressions.
- Resolve DOM-independent Markdown utilities in preview workers, retaining browser exports in production's main bundle and verifying healthy inspector output alongside editable math diagrams.
- Reflow Git rows at their actual content width with measured virtual-row spacing, initialize toolbar-menu keyboard focus after its portal is positioned, and preserve top-bar reset-button clearance. Bound screenshot readiness with stage diagnostics and add paused/running animation regressions.
- Remove the duplicate inner frame from the ordinary mobile/tablet mode selector while retaining its standalone border at high app zoom.
- Convert toolbar-menu and top-bar popup positioning into the zoomed page's coordinates, reflow the toolbar customizer and wrap final tour actions, with keyboard, scrolling and complete-tour regressions.
- Align vulnerable transitive KaTeX copies with the patched renderer dependency, retaining the existing integrity pin and adding real Mermaid math-label compatibility coverage.
- Size legacy dialogs and the command palette against the effective app-zoom viewport, reflow snippet/theme editors at their own width, and prevent frontmatter fields and conflict choices from overflowing. Add 48 hosted zoom regressions with screenshot attachments.
- Serialize Mermaid configuration and rendering across previews and exports, restore settings after failures, and preserve diagram preparation error causes.
- Keep bibliography dialogs within the effective zoomed viewport and focus the health summary before its lower maintenance controls can scroll the opening view.
- Retain export and publication operation ownership through vault transitions without resetting pending locks from effects.
- Apply shared panel divider clearance in the loaded stylesheet, preserve desktop footer identity beside progress, normalize diagram renderer line endings, and disambiguate Unix process-group termination arguments. Add hosted geometry regressions without relaxing visual comparisons.
- Make sticky inspector tabs and template dialogs opaque over underlying text, load visible vault placeholders, capture the top of print pages, and show readable EPUB section labels while retaining precise navigation anchors.
- Bind exports and publication plans to their originating vault, serialize competing export profiles, preserve successful exports after auxiliary refresh failures, and keep dry-run diagram previews free of asset writes.
- Respect enclosing Markdown fences and preserve list/blockquote containers during diagram export, stop on preparation failures, encode generated image destinations, and omit separator-only bibliography metadata rows.
- Rasterize exported Mermaid diagrams with SVG labels so Chromium can save real PNG assets; protect the export label setting from document overrides and restore interactive preview configuration afterward.
- Protect source, repair and Python-session recovery content with private Unix storage; refuse linked vault lock storage, ambiguous or incomplete Drive identity searches, and resource-copy destinations containing existing data.
- Reject URL-shaped local reader paths consistently across platforms, retain recoverable backup state after interrupted rollback, and use the daemon's actual identity for headless export jobs.
- Reflow asset, diagram and capture content at the available pane width; theme repair and quick-capture inputs and retain attached checkbox text. Expand worker regression coverage for narrow panes and delayed workflow ownership.
- Balance note-tab controls and close-button spacing, separate the health badge from its header divider, and localize first-party activity labels in German and Persian workspaces.
- Correct history comparison column placement, prevent narrow-rail note-label overlap, preserve calendar-icon geometry, and normalize palette focus clearance, collection spacing, toolbar customization and conflict-dialog controls. Review every hosted image through per-image ledgers and strengthen loaded-PDF and held-loading evidence.
- Keep Portal Pin attached to its checkbox, theme Portal and planner controls, separate Support/module content from dividers, and prevent header-section overlap at intermediate magnification. Normalize template close icons and retain real newlines in snippet evidence.
- Use consistent SVG close controls in outline, text-prompt, link-rewrite and external-link dialogs, and allocate footer status space at the available width under magnification.
- Preserve recovered IPC frames, reject ambiguous Drive revision identities, redact deployment credentials in timeout errors, and stop Unix descendants that ignore graceful termination.
- Apply the selected interface font to body text and controls, repair an undefined planner color token, and guard mobile revision previews against late completion after closing history.
- Keep release-download credentials on their original HTTPS origin and preserve existing binaries until size/digest checks and atomic promotion complete.
- Bound MCP diagnostic history and redact retained text before truncation. Add sync content-preservation cases from the supplied multi-service archive assessment.

### Added

- Add bounded per-vault workspace tabs with main/side docking, ordering, saved references, guarded closure and inert restoration. Preserve source drafts and Python ownership across tab changes; integrate permission-aware plugin workspaces into the module manager and activity navigation.

- Add vault-owned persistent Python sessions in Runtime console with reviewed environments, per-cell consent, live output, bounded variables/PNG plots and stop/restart. Guard pending startup ownership and require confirmed shutdown before vault changes.
- Add standalone source editing with byte-preserving save/recovery, reviewed Overleaf source exchange, and opaque Markdown revision hosting through Google Docs. Add local Graphviz DOT rendering with bounded cancellable workers, plus live Mermaid preview and diagram zoom/pan.
- Add reviewed vault repair plans with immutable recovery receipts, source checks and fail-closed asset reference scans. Add measured vocabulary evolution from retained revision sources and readable search match emphasis.
- Add bounded offline Markdown-to-PDF typesetting with bundled fonts, local raster snapshots and third-party notices. Add finite, explicitly authorized Drive polling and reviewed Google Docs text-copy workflows.

- Add Database Studio filters, table/list/gallery views, guarded scalar metadata edits, saved view recovery and bounded declarative formulas/aggregates. Add reviewed capture and paginated Zotero imports, citation usage, abstracts and literature note creation.
- Add vault-scoped raster image and audio previews with type checks, 32 MiB limits and local URL cleanup; PDF/EPUB annotation behavior remains separate. Add real revision heatmaps and descriptive vocabulary comparison.
- Add Publishing Studio review/build/deployment controls with bounded logs, source receipt checks and immutable deployment snapshots. External deployment remains an explicit configured action; live provider verification is pending.
- Add passive original-source capture snapshots and complete authored German/Persian Help bodies with localized search, answers and walkthroughs.

- Add bounded, permission-gated declarative plugin workspaces and first-party Diagram Studio, Asset Deck, Runtime Console, and Semantic Inspector entry points. Research notes preserve their source links; asset usage comes from the derived link index with explicit partial-result reporting.
- Add measured embedding diagnostics and PCA projections, provider/model provenance checks, opt-in reindexing, and secure semantic credential controls.
- Add explicit Canvas note relations with board/connector provenance, graph and DQL visibility, transactional reconciliation, and undo/redo editing.
- Add reviewed weekly task/event planning, Google provider revision checks, and vault-content checks before applying imported task changes.
- Add an opt-in Typst PDF export profile and bounded compiler preflight through the shared process broker.
- Add Google Drive collaboration transport with separate read/write consent, immutable revisions, conservative three-way merge previews, and stale-checked local application. Live account verification remains pending.
- Add the offline mobile kernel and touch-oriented mobile application.

### Fixed

- Keep checkbox text attached to its control, stack narrow plugin headings, theme fresh source/publishing forms, and restore visible focus outlines. Reflow workspace chrome through maximum app zoom while keeping panel fields and tab actions reachable; expand visual regression coverage for populated forms, both appearances and text directions.

- Keep modal keyboard focus inside expandable sections, constrain header tooltips in narrow RTL layouts, and provide larger database, publishing and collaboration touch controls. Keep capture controls locked while an ignored pending operation finishes.

- Distinguish explicit permanent Google OAuth refresh errors from temporary or malformed responses; bound token response reads, validate token values and expiry arithmetic, and keep raw authentication responses out of error messages.
- Preserve displayed source revisions in coordinated database edits; reset Zotero previews when account keys change; restore a reload action after interrupted saved-view loading.
- Bound writing-history sidecars and validate dates; reject ambiguous/structured frontmatter cell edits, retain unique asset recovery copies and restrict diagram processing output and local-file/network access.
- Decline publication when YAML keys can ambiguously override privacy metadata, and clear article-specific attribution when extracting a different source.

- Use the installed CSL processor's string-return contract for complete citations, preserve narrative/grouped citation semantics, and map bibliography entries correctly after sorting without repeatedly regenerating the bibliography. Invalidate stale formatting when references change.
- Preserve the distinguishing part of long note filenames and expose folders for duplicate basenames in the note rail.

- Preserve pending editor drafts before note, tag, section, and block renames; refresh rewritten active backlinks and keep failed rename dialogs open.
- Bound activity-history reads and compact oversized histories; keep each rename recovery backup immutable instead of overwriting earlier versions.
- Correct report-confirmed Canvas, Kanban, snippet, graph-label, collection-state, settings, status, RTL navigation, tag-count, and inspector-metric presentation defects.
- Format resolved bracket citations in rendered output while preserving missing keys and literal code examples; suppress unopened-vault health metrics and display unknown measurements honestly.
- Keep custom theme values readable on narrow screens, improve empty-editor text contrast, align triage metrics, and draw writing-history values at their final scale from the first frame.

- Stop reporting Scriptor's own extended task markers (`[/]`, `[-]`, `[>]`) as missing link references. The reference lint only recognised GFM's `[ ]` and `[x]`, so every note using an in-progress, cancelled, or forwarded task showed a `Problems 1` warning that no diagnostic could explain — the vault was healthy, the workbench queues were empty, and the single "problem" was a task the app had written itself.
- Stop the Split and Preview surfaces eating the brackets of `[/]` task lines. The Markdown parser read the extended markers as shortcut link references, and the WYSIWYG view then hid the brackets as link syntax, rendering `- / Draft methodology` instead of the authored `- [/] Draft methodology`.
- Stop painting the closing `]]` of every `[[wikilink]]` red in the source editor. Monaco's bracket-pair colorizer reported the second bracket as an unexpected closing bracket; Markdown has no bracket syntax to match, so the colorizer is now off for the note editor.
- Show a neutral `—` instead of the ungrammatical `— min read` for a document with no reading time.
- Read the vault health cache status as `Fresh`/`Stale`/`Rebuilding` in every surface instead of showing the raw lowercase `fresh` wire value in the health dashboard, and name the citation metric `Unresolved citations` everywhere so the inspector and the health dashboard describe the same number the same way.
- Accept frontmatter delimiters written by Windows editors and by YAML itself: trailing horizontal whitespace and CRLF after the opening `---`, and the `...` end-of-document marker. Both the indexer and the Markdown preview already stripped such blocks correctly, but the indexer now does too rather than leaving the metadata in the note body.
- Derive every task-marker pattern from the task status registry, so `[>]`-marked tasks are no longer counted as a word in the editor status bar and the `[/]`, `[-]`, `[>]` markers keep working in list toggles, marker stripping, search previews, and the exported document.
- Show both directions of a reciprocal link in the knowledge graph. The edge offset was applied along each edge's own perpendicular, and reversing an edge reverses that perpendicular too — so the sign that should have pushed the two directions apart cancelled out and the pair stayed exactly collinear. A graph that reported four edges drew two visible lines, because each pair of arrows landed on the same pixels. The offset now comes from a pair-canonical normal, so the two directions sit on opposite sides of the link and clear the arrowhead.
- Stop edge lines cutting through note names in the knowledge graph. Labels are drawn after the edges, so they now carry a surface-coloured halo that knocks a clear plate out of any line running behind them.
- Stop printing an export profile's format twice. The badge beside the profile name repeated it verbatim for every profile named after its format — `HTML HTML`, `PDF PDF`, `LaTeX LATEX`. It is now shown only when it says something the name does not, which keeps `Reveal.js slides` distinguishable from `HTML`.
- Name the active note once in the export centre. The header already said `Active note: …` and the footer repeated it as `Active: …` in the same dialog; the footer is gone, because the header carries the active note and becomes the live `Exporting …` line while a run is in progress, and Cancel was already in the header.
- Style the diagnostics opt-in like the subsystem toggles beside it. It was a bare checkbox in a row of tokenised status pills, so the one control there that really was a toggle looked like static text. It is now a pill button with the same pressed state, and the settings forms keep their checkboxes.
- Stop every assigned keyboard shortcut repeating itself under its own input. The helper read `Displays as Alt+I` directly beneath an input that already showed `Alt+I`, because the defaults are stored in the same human-readable form the input renders. It now appears only when normalising actually changes the shortcut, such as `mod+i` becoming `Ctrl+I` or a Mac glyph row; an unassigned row still says `Disabled`.
- Show what changed before restoring a revision. The comparison showed two static raw Markdown blocks and a single word count, so the size of a change was impossible to judge before committing to a restore. It now carries a line-level diff and +/- counts derived from the two texts already loaded, marked by both colour and a leading glyph, with the raw panes still available behind a toggle. No author, source, or git metadata is shown, because none is recorded.
- Disable the formatting controls in the rendered view. Switching an open note to Preview left Bold, Italic, Link, Typography and Insert enabled and clickable even though there is no text cursor behind the toolbar, so the controls looked live and did nothing. They now require an open note *and* an editable surface. View-mode and editor-setting controls are unaffected, and returning to the source view re-enables them.
- Stop one unparsable diagram from taking the rest of the page with it. Mermaid’s runner is all-or-nothing: it rejects on the first diagram that fails, so a single bad fence left every later diagram unrendered and the broken one sitting there as ambiguous body text with nothing to say a render had been attempted. Each diagram now renders independently, and one that fails becomes a labelled block carrying the reason and the author’s original source, so it can be repaired.
- Keep the inspector tabs on one line and stop clipping their labels. The tablet band explicitly set `white-space: normal` with `overflow-wrap: anywhere`, so `Rendered output` broke across two lines and doubled the tab bar height, and the row gave every tab an equal third of its width, which truncated the longest label even when the bar had room. Tabs now size to their own labels, never wrap, and keep their full name on the accessible name when the panel is genuinely too narrow.
- Make every export profile reachable in the export centre. The profile list carried its own capped scroll inside a panel body that already scrolls, so it became a nested scroller: a card was sliced through mid-badge with nothing to indicate there was more, and ePub and Reveal.js sat entirely below the inner fold. Two of six configured profiles were effectively hidden. The panel body is now the only thing that scrolls, and every card stays whole.
- Keep the status strip one row so the bottom dock never grows two lines. Three separate rules each let the footer wrap: the narrow-viewport band forced the repo-state onto its own full-width row, the docked-panel contract did the same whenever a companion panel like MCP was open, and the repo-state itself was allowed to flex-wrap. The result was a strip of two or three lines, with the vault name dropping below the status pills. The summary keeps all four of its children on one row, the repo-state may no longer wrap, and the vault identity is dropped when space is tight because the sidebar header already names the vault.
- Report the footer subsystem badges' pressed state in the same sense as they are painted. `aria-pressed` meant the opposite of the badge's own appearance, so a screen reader announced "pressed" for whichever looked switched off — and disagreed with the diagnostics pill in the same row.

- Make the MCP authorization level a real radiogroup. It was four independent `aria-pressed` toggle buttons in a generic group, so a screen reader announced four switches rather than one setting with a current value, and a `Current: Read only` badge existed only to restate in prose what the control should have conveyed itself. It is now `role="radiogroup"` with `role="radio"` children, roving tabindex and arrow/Home/End navigation, and the badge is gone.
- Bound the MCP tool result and give it a copy control. The result box had no maximum height, so a large result grew the docked panel until its content was cut off at the viewport edge with nothing to indicate there was more below, and there was no way to take the JSON without selecting it by hand. The box now scrolls within itself and copies verbatim, reusing the existing clipboard helper.

- Remove the permanently disabled Enable toggle from a plugin awaiting permission review. `PluginRegistry.setEnabled` refuses a plugin whose required permissions were not granted for the active vault, so the toggle could never act; it sat inert directly above the `Review and grant required permissions` button that is the only way to change the state. The toggle now appears only where it can do something — to turn a plugin off, or on once consent exists.

## 1.2.8 — 2026-09-26

### Fixed

- Make the tablet daily-note geometry contract assert the actual grid fit and intentional ellipsis behavior instead of intrinsic scroll width, which is expected to exceed the compact button width.

## 1.2.7 — 2026-09-25

### Fixed

- Tighten the compact daily-note button spacing so the date label fits within the tablet sidebar without a fractional-pixel overflow.

## 1.2.6 — 2026-09-25

### Fixed

- Give tablet-width Inspector tab buttons a small layout buffer so labels stay within their buttons on fractional release-runner widths.

## 1.2.5 — 2026-09-25

### Fixed

- Poll the tablet Inspector tab geometry contract until the rail has settled, preventing a transient layout measurement from blocking the release quality gate.

## 1.2.4 — 2026-09-25

### Fixed

- Keep Inspector tab labels inside their tablet-width buttons so the release screenshot-geometry gate and narrow layouts cannot report clipped controls.

## 1.2.3 — 2026-09-25

### Fixed

- Render Mermaid diagrams, highlighted code blocks, and executable MPE chunks inside the writable Preview and Split surfaces while preserving click-to-edit Markdown source.
- Make native desktop close safe and observable by allowing the guarded window destroy, showing save progress, and routing tray Quit through the same pending-save close path.

## 1.2.2 — 2026-09-25

### Fixed

- Let top-bar panel buttons close their docked panels on a second click, show Support by default, and keep top-bar status hints from covering the sidebar.
- Migrate the old Support visibility default only once so an intentional choice to hide it persists across reloads.
- Keep empty-editor actions and tagline within their card and simplify the cramped history/vault control framing.
- Let narrow Inspector tabs wrap, show a compact daily-note date, and use a compact workspace selector at tablet width without clipping or overlap.

## 1.2.1 — 2026-09-24

### Fixed

- Keep fresh narrow workspaces at readable 100% scale while preserving explicit zoom, full-size touch targets on coarse-pointer layouts, keyboard focus when switching note tabs, and editor view controls during horizontal toolbar overflow.
- Let PDF/EPUB Reader content use the available panel height, render Kanban checkbox states with meaningful icons and names, and provide a direct new-board action for non-board notes.
- Improve small-text contrast, modal opacity, Kanban card spacing, inspector outline placement, and the clarity of English Help content within Persian UI.
- Give document tabs and Kanban cards valid accessible ownership, and clarify the mobile Inspector and workspace Tools labels.
- Keep command-palette note search and toolbar customization visually stable while typing or scrolling, with clearer busy-state accessibility.
- Keep table-of-contents links aligned with heading IDs after the final HTML sanitizer.
- Open the selected Help guide directly from search results so its tour controls are available.
- Treat incomplete backup-restore journals as unresolved, preserve rollback evidence, and avoid reopening an unreconciled vault session.
- Re-sanitize renderer and embed output after extensions or diagram promotion, and report malformed task filters and indexed tag data rather than silently widening or emptying results.

### Changed

- Make editor Preview and the right side of Split directly writable visual Markdown surfaces backed by the same canonical draft as Source. The Inspector's Rendered output remains the read-only fidelity/reference view.
- Preserve ordinary authoring newlines in live rendered preview by default and synchronize Source/Preview by the active cursor line as well as scrolling.
- Add direct answers and contextual first-open Help guidance, plus granular manual guides for dialogs, workspace controls, and recovery surfaces.
- Update the grouped npm and Cargo dependencies and their lockfiles.

## 1.2.0 — 2026-09-22

### Fixed

- Keep newer drafts and active-document identity intact when disk reloads, same-tab activation, navigation, or tab fallback reads complete late. Tab closure now waits for a successful fallback and does not discard edits made during its final save.
- Prevent repeated native close requests from bypassing an in-progress save. A flush that leaves newer work pending no longer authorizes closure; close failures keep the window recoverable.
- Scope mirrored Google Tasks to the active vault so one vault cannot complete another vault's tasks in a shared list. Ambiguous legacy markers are left unchanged; exact stable task-ID matches migrate to vault-scoped markers. A failed post-write refresh blocks another mirror until the task list is refreshed successfully.
- Preserve contextual Help ownership when keyboard focus moves to a widget's help controls, and use two-column health metrics in narrow inspector rails.
- Repair stale source-test browser stubs and workflow assertions. Extract unchanged startup-vault ownership from the App hotspot without raising its size limit.
- Centralize Help in one top-bar/command-palette entry while keeping contextual F1; remove injected per-panel question marks and automatic first-use guide invitations.
- Keep the native close-save window guard out of browser/E2E runs so screenshot evidence no longer logs false `currentWindow` failures.
- Preserve dense graph geometry by fitting the completed force layout as a whole instead of clamping individual nodes to the viewport border; dense canvases now reveal labels on interaction instead of rendering an unreadable label wall.
- Deduplicate visual evidence around current-run captures and the tracked gallery; screenshot refreshes no longer carry a stale previous-gallery hero copy.

## 1.1.1 — 2026-09-18

### Fixed
- Close the backup-restore data-loss window: a completed replacement is now reported through four terminal statuses instead of a boolean, so a promotion that failed to write its completion marker is never treated as rolled back, editor persistence resumes only for a genuinely rolled-back restore, and the restored lifecycle and index rebuild run only once a fresh vault session owns the restored tree.
- Sandbox LaTeX compiler output inside the active vault: output directories are validated without creating anything before authorization, reject absolute paths, `..` traversal, and symlinked ancestors, and the bridge and native command now build the authorization scope as a collision-free JSON pair rather than an ambiguous delimiter-joined string.
- Unify the status-bar word-count delta and reading time on the same semantic tokenizer as the editor draft, so markdown structure is no longer counted as words against a persisted baseline.

## 1.1.0 — 2026-09-18

### Fixed
- Dispatch documentation screenshot refresh automatically after successful release publication; retain branch-only, non-forced screenshot updates.
- Restore readable Monaco line-number contrast in light and dark themes, with measured browser regression checks.
- Fit MCP authorization cards to the docked panel width so mode labels remain readable.
- Style settings dropdowns with the shared field sizing, radius, and focus ring instead of unstyled native chrome.

### Added
- Expand documentation screenshots with MCP tool results and audit, plugin permission review and enabled state, and workspace appearance controls; add four README gallery images.

## 1.0.12 — 2026-09-17

### Added
- Added Google Calendar and Tasks integration directly to the Tasks workspace, supporting bidirectional synchronization, provider status diagnostics, upcoming event listings, and idempotent task mirroring with stable source markers.
- Added Tectonic-based LaTeX compile controls and discovery to settings and the inspector rail, featuring process tree cancellation, vault-relative output path sandboxing, and job history tracking.
- Added recovery journaling and automatic rollback for interrupted or crashed vault restore operations.

### Fixed
- Remediated headless daemon session verification by enforcing monotonic session identity checks across all vault-relative RPC bridges to prevent daemon split-brain states.
- Hardened Git merge commit integrity: selected-file commits now dynamically resolve MERGE_HEAD parents, use authoritative merge indexes, reject partial merge commits, clean up sequencer state transactionally, and preserve unrelated index staging.
- Resolved editor and canvas persistence race conditions: serialized pending saves on vault switches and unmounts, eliminated note navigation hangs on clean documents, and added revision CAS guards to prevent data loss.
- Hardened backup restoration: staged restore lifecycle events (restore-starting -> files-restored -> index-rebuild -> restored), invalidated stale persistence timers, and isolated the vault-backup-* directory namespace.
- Improved viewport and UI responsiveness: added sticky footers to settings and publish dialogs, fixed 3-child status footer grid alignment to prevent vertical label wrapping, enforced >=44px mobile touch targets, and fixed MCP authorization card stacking.
- Refined Markdown rendering and statistics: implemented an O(N) semantic tokenizer filtering markdown syntax from word and reading counts, and injected dataTaskState attributes for checkbox contrast.

## 1.0.11 — 2026-09-16

### Added
- Added customizable editor format toolbar with toggleable action groups, popover formatting controls, drag-and-drop ordering, and persistent toolbar settings across editing modes.
- Added recent-vault path disambiguation in the workspace switcher so colliding folder names display their distinguishing parent directory in menus and screen-reader labels.

### Fixed
- Hardened Markdown preview mode synchronization, scroll tracking, and rendered-mode surface transitions.
- Restored visible task list checkboxes and bullets in rendered preview mode across all application themes.
- Improved light-mode gutter contrast, selection indicators, and responsive panel clipping boundaries.
- Hardened daemon IPC transport connections with exponential retry backoff under loaded test and execution environments.

## 1.0.10 — 2026-09-13

### Fixed
- Finalized the corrected release-quality gate for the localized resource-sharing tab. The failed, unpublished v1.0.9 attempt remains traceable in the release history; this patch is the publishable successor.

## 1.0.9 — 2026-09-13

### Fixed
- Completed the release-quality correction that was validated on `main` after the unsuccessful 1.0.8 production run. This patch release carries the corrected source-contract evidence without moving the immutable 1.0.8 tag.
- Made every mixed-script run in the Persian documentation bidirectionally isolated, so English product and technical terms keep their reading order inside RTL prose.

## 1.0.8 — 2026-09-12

### Added
- Opt-in semantic (embedding) search: a vault config `semantic` section enables ollama (local) or OpenAI embeddings; sync embeds only changed notes (sealed spans redacted first, deletions and model changes pruned), and search returns nearest notes for a hybrid overlay. Unconfigured vaults keep keyword-only search with no new network calls.
- Bibliography (`.bib`) parsing now runs through the citation engine (hayagriva's BibLaTeX grammar) instead of a hand-rolled regex scan: quoted values, nested braces, and `@string` macros parse correctly, fields can no longer bleed between entries, and a file that cannot be parsed is skipped with a warning instead of failing the whole vault rebuild. Author names normalize to "Family, Given" and entry types map to their canonical CSL kinds for the citation renderer.
- Source-test and version-contract file discovery now goes through git (`ls-files`, tracked plus untracked-not-ignored), so ignored build output can never enter the gates while brand-new tests still run without a commit.
- Improved high-volume vault performance: wikilink resolution reads the SQLite index instead of scanning every note, full rebuilds commit in 500-note batches, the search index keeps a 256MB memory map, only the word being typed gets a prefix-match wildcard, file watchers ignore internal metadata folders, the graph canvas caches theme colors outside its draw loop, history snapshots are throttled during rapid autosaves, and preview renders are cached by content. Release builds now ship with thin LTO, stripped symbols, and the mimalloc allocator.

### Fixed
- Polished the screenshot-reviewed workspace surfaces: docked Git changes no longer clip row actions, companion panels no longer cover footer/repository state, Preview QA labels have readable hierarchy, the Inspector no longer mislabels unresolved citations as total citations, Knowledge repair and Note History use intentional empty/preview states, onboarding is fully opaque with visible progress, plugin navigation stays on one row, Vault Health keeps its 3×3 diagnostic matrix, inspector cards no longer jump on hover, and dark screenshot/E2E workspaces now let the editor follow the app theme instead of pinning a white Monaco surface.
- CSS fallback zoom compensates the workspace height, keeping the editor, inspector, and dock inside the window at both reduced and enlarged zoom.
- Windows daemon and client writes split frames to fit the local pipe buffer and retry zero-byte writes within their existing deadlines. Large health responses no longer abort midway and leave the CLI waiting for a timeout.
- Publishing retains completed writes and recoverable state if a later output read fails, for both write and delete phases.
- The terminal UI's transitive LRU cache is updated to the patched release for RUSTSEC-2026-0253.
- Editor toolbar groups wrap within the writing column instead of hiding controls beyond the inspector edge. A bounded toolbar scroll area preserves writing space on short screens; regression coverage checks all three inspector modes at desktop widths.
- Windows export destinations resolve existing ancestors before scope comparison, accepting ordinary and verbatim paths while rejecting destinations outside the vault. Relative destinations are written under the validated vault root.
- Jobs reopens its panel when status-dock chrome is hidden. Screenshot capture enables its intended suite, and responsive visual tests use the available Publish and MCP entry points.
- Parallel bibliography/search tests use separate vault databases. Native regression expectations now match successful-write-only publish ownership, extension-preserving conflict sidecars, preserved wikilinks, and authored notes in generic build-named folders.
- Cache upgrades now run every migration step through the current schema in one call. Legacy task paths survive caches with either one or both source columns; missing note IDs are backfilled before task reconciliation. Existing caches missing version metadata request recovery instead of being silently marked current.
- Health diagnostics distinguish existing image attachments from missing note links.
- Generated operation-contract checks tolerate Windows checkout line endings while still detecting content drift.
- Source archives honor Git ignore rules and retain symlink-safe traversal. Packaging tests use isolated source fixtures, avoiding nondeterminism and repeated compression of live build output.
- The store keeps its navigation near the top at high text zoom by leaving note-health and quality cards in the note inspector and preview modes.
- The task date validator no longer accepts partial dates. It delegated to `chrono`, whose `%Y`,
  `%m` and `%d` take any digit count, so `26-12-31` was a valid date (year 26) and `2026-1-31` was
  too, while the renderer writes zero-padded ISO dates; the shape is now checked before the calendar
  is. The validator's own test also asserted that `2026-12-31` was both valid and invalid, so it
  could never pass; it now checks a one-digit month and an impossible month instead.
- Note aliases keep the order the frontmatter declares. The parser sorted them before de-duplicating,
  which reordered the list the author wrote (and broke the pre-existing frontmatter-alias test); the
  de-duplication now keeps the first occurrence in place.
- The layout blueprint matches the combined layout: side rails shrink beside the editor above the mobile breakpoint, with compact top-bar controls and independent panel scrolling.
- CI annotations now carry the test failure detail, not just the last lines of the log. A
  `cargo test --workspace` failure published only cargo's per-crate progress lines, because the
  assertion block sat above the tail window, so the check read `error: test failed` with no name.
  The wrapper now lifts `---- name stdout ----`, panics, assertions, and `error[E..]` lines out of
  the whole log and appends them after the tail.
- The `tantivy-indexer` schema-version test matched on the result instead of calling `unwrap_err()`,
  which needed `Debug` on `TantivyIndex`. The crate's test target had never compiled: clippy checks
  every target, but it kept failing on the daemon library first, so nothing reached it.
- The daemon's transport tests import the two framing helpers they use. Moving frame I/O into
  `transport/framing.rs` trimmed the parent module's imports, and the test module had been resolving
  `read_frame_resyncing`/`write_frame` through that parent scope, so `scriptor-daemon (lib test)`
  failed to compile with four `E0425` errors - invisible for a while because clippy's other errors
  ran first and the log tail only showed those.
- The daemon no longer stores an endpoint nonce that nothing reads. `main` verified each request
  against that `DaemonState` copy and skipped authentication when it was unset; the transport now
  compares requests against the nonce taken from the endpoint file it wrote and refuses to serve
  without one, and the field's leftover has been removed along with the IPC source contract that
  asserted the copy instead of the check.
- Loading a canvas board validates the parsed file instead of casting it. A `.canvas` file that is
  valid JSON but not a canvas document (a truncated write, an edit made outside the app) used to be
  handed straight to the renderer, where the missing layers or blocks array threw; the board is now
  left as it was and the panel says why.
- `clip` names a new note after the captured page title even when that title has no ASCII
  alphanumerics. The filename slug kept only ASCII letters and digits, so a Japanese, Greek, or
  emoji title slugged to nothing and produced a note named after the timestamp alone; the title is
  now used directly, minus path separators and control characters, with its limit counted in
  characters so a multi-byte title cannot be cut in half.
- `scripts/ci/invoke-logged.ps1` keeps the *end* of a failed step's log when it shortens the CI
  annotation and strips the per-line timestamp prefixes. The old truncation kept the first 3 500
  characters of a 20-line tail, which is exactly the part that never contains the failing
  diagnostic, so heavy steps reported "exit code 1" with the real error cut off; the annotation now
  also lists the last `==>` stage markers so the running step is identifiable.
- Renaming a note no longer rewrites wikilinks, markdown links, and reference definitions that a
  note quotes inside a fenced code block or an inline code span. The rename rewriter replaced
  matches across the whole document, so documentation *about* links was silently edited, while the
  tag rewriter already skipped those regions; link rewriting now follows the same rule and keeps
  every byte outside the rewritten links, including CRLF endings and trailing blank lines, intact.
- Truncating a public error message in the daemon walks back to a UTF-8 char boundary before
  cutting at 2048 bytes. `String::truncate` panics on a mid-character index, so an error naming a
  note with a non-ASCII title or path long enough to hit that limit could panic the request handler
  instead of being redacted; the ellipsis is also appended with `push` now that it is a char.
- Task indexing writes the canonical note id into `tasks.source_note_id` again. Separating that
  column from `source_note_path` left every producer still passing a vault-relative path, and
  because the column carries a foreign key on `notes(id)` with `foreign_keys=ON`, an incremental
  index (a note save, `indexer_sync_note_tasks`, a single-note rebuild) aborted with
  `FOREIGN KEY constraint failed` and rolled the whole write transaction back — the failure the
  Windows release smoke reported. `sync_note_tasks` now also mirrors `source_note_path` from the
  notes row, so the navigation path no longer survives only in migrated caches while every
  re-index leaves it null, and the task row, the DQL `task:` projector, and the desktop task
  update all read the path from that column instead of decoding a note id as a path.
- Deleting or moving a note out of the index reconciles its task rows by canonical note id. The
  `tasks` filter still matched on `source_note_id` with a vault-relative path, so the retired
  note's tasks and their tags survived in the cache and kept appearing in task queries.
- The MCP browser end-to-end harness now binds a vault identity. The draft tools started requiring
  a stable `vaultId` to stamp a proposal, so `mcp.proposePatch` threw inside the harness, every
  write-approved scenario came back `mcp.invoke_failed` with an empty draft queue, and all five
  MCP specs failed. `packages/mcp` additionally pins the new guards with behavioral tests: a
  missing vault identity is refused, a runtime without a write bridge must not advertise its tool,
  a draft cannot be approved twice, and a draft cannot be approved after the runtime is rebound
  to another vault.
- Cleared the remaining `clippy -D warnings` failures in the daemon: the outside-lock capability
  check in `transport.rs` is a single let-chain, and the subscriber snapshot in
  `events.rs` documents why its `collect` has to stay (it releases the lock before delivery)
  instead of tripping `needless_collect`.
- `scripts/validation/tui-smoke.mjs` streams the smoke output live *and* re-emits its tail when
  the run fails. The child previously inherited stdio, so the CI annotation carried only
  "command failed with exit code 1" and gave no way to distinguish a compile error from a
  runtime panic.
- Recovering or aborting an interrupted note rename whose transaction manifest predates the
  original/intended hash records again restores every rewritten note's backup and rolls the file
  move back. Previously those manifests either kept links pointing at a file the rename never
  created, or the rollback was rejected outright as a hash mismatch against an empty expectation.
- Reader panels derive the viewer location and frame readiness from the document type they were
  resolved for, instead of clearing that state from inside an effect. Switching documents no longer
  renders the previous viewer for a frame, and the React cascading-render lint rule passes again.
- Pinned the transitive `@xmldom/xmldom` that `epubjs` pulls into the desktop bundle to 0.9.12, so
  `pnpm audit --prod` and the supply-chain gate no longer report GHSA-6gmq-8vp8-gcm6.
- Restored the logged invocation of the desktop crate compile step: a Rust compile failure now keeps
  reporting its compiler diagnostics as a check annotation, with the per-step timeout and evidence
  log the inline wrapper had dropped.
- Split the daemon transport module's deadline-bounded frame I/O into
  `crates/daemon/src/transport/framing.rs`, bringing `transport.rs` back under its module-size
  ratchet instead of leaving the split half-finished.
- Adapted `crates/vault` to the `fs4` 1.x API it was bumped to (1.x has no `fs_std` module and names
  the exclusive lock `FileExt::lock` instead of `lock_exclusive`; the call is written as a qualified
  path because std's newer inherent `File::lock` would otherwise shadow the trait method), which was
  the sole reason every Rust job on the branch failed: the unresolved import aborted the build before
  any other crate was checked. With vault
  compiling again, three further errors in the daemon transport surfaced and are fixed here: the
  endpoint nonce is cloned into `DaemonState` instead of moved out of the endpoint that is still
  needed for the expected nonce and endpoint recovery, the nonblocking disconnect probe reads
  through `std::io::Read` (which the module no longer imported), and the queued `git_push` call is
  wrapped in a closure so the queue's `&PathBuf` repository root coerces to the `&Path` the git
  helper takes. The nested `if let` in `save_note_with_options` that
  `cargo clippy --workspace --all-targets -- -D warnings` rejected is now a single let-chain.
- Re-exported the guarded rename entry points (`rename_apply_guarded`, `rename_apply_staged_guarded`)
  from `scriptor-vault`'s crate root. The rename pre-condition was added to the rename module without
  extending the root re-export list, so the daemon's rename dispatch and the desktop
  `vault_rename_apply` command referenced names that were never in scope; the desktop command also
  still imported the unguarded `rename_apply` while calling the guarded form.
- Kept the reviewed September RustSec ledger with 18 owned exceptions and its recorded evidence; integration does not reintroduce the removed `fxhash` exception.
- The a11y smoke now accepts the editor workspace's localized `aria-label` binding alongside the old literal, so translating the shell no longer reads as a missing accessible name.
- Closed the supply-chain audit failure that turned the `main` branch red: pnpm overrides bump `@xmldom/xmldom` to 0.9.12 (XML fragment injection via epubjs, GHSA-6gmq-8vp8-gcm6) and `dompurify` to 3.4.14 (four advisories via mermaid/monaco-editor), so `pnpm audit --prod` reports no known vulnerabilities again; the renderer XSS suite, build, and workspace e2e flows all pass against the bumped versions.
- The store panel now renders without a single inline style object: the remaining 45 one-off styles (section tab pills, MCP mode radios, audit rows, feature-flag rows, preset cards, plugin consent sections, banners, shell/tablist/body) moved to state-variant classes in `store-panel.css`, with all four store tabs pixel-verified identical to the previous render.
- The status footer collapses to a single slim row (~52px, down from ~105px) by default: the dock tabs and output panel unmount until the chevron next to the Jobs button reveals them, the choice persists per device, and Jobs/programmatic dock jumps still force the dock open.
- Screenshot capture gained `-UpdateBaselines`: `pnpm screenshots:capture -UpdateBaselines` regenerates (instead of verifying) the win32 baselines and also refreshes the visual-review dark/tablet baselines and the mirrored docs PNGs in one run on the Windows runner.
- The editor theme toggle is now three-state — auto (follow the app theme, the default) → pin light → pin dark — with `aria-pressed` and a spoken label that name the current state; an explicit pin survives app theme flips and auto tracks the app theme in both directions.
- Smoothed the keystroke path end to end: draft stats, citation extraction, the inspector rail, and outline/lint/autocomplete work from one shared `useDeferredValue` draft so heavy re-derivation lags the keystroke instead of blocking it (the editor itself still commits immediately).
- The editor workspace, tab strip, inspector rail, and status footer now speak the configured locale (444 keys per locale, en/de/fa): every toolbar tooltip, toggle label, empty state, export/publishing action, and status readout in those shells is translated instead of hardcoded English.
- Dark-theme note-search placeholder text now uses the secondary text token (≥8:1 on dark surfaces) instead of the browser-default ~4.2:1.
- E2E coverage tracks the new dock default: the width-reflow test now exercises the chevron reveal (dock unmounted → expanded → clean → Output panel) and `waitForWorkspace` no longer demands the top-bar vault badge that yields at tight widths by design.
- The store panel's repeated flex/typography patterns moved from 32 inline style objects to shared `store-panel.css` classes; one-off micro-styles stay inline, and the leftover `console.log` in the delete-note controller validation script is gone.
- The right inspector panel no longer overlaps or stacks on top of the editor at desktop widths: the workspace grid now squeezes its vault sidebar and inspector rails proportionally (width caps shared as percentages of the workspace), so all three columns stay docked side by side from ultrawide down to the mobile reflow, and manual resizes still win whenever they fit.
- Hardened the Monaco wrapper against out-of-order value echoes: a stale parent-state re-render could call `setValue` over newer model content under heavy load, reverting just-typed keystrokes; external values (note switches, transforms, file reloads) still apply, echoes never do.
- Added RTL mirroring for the Persian locale: the vault/inspector rails, docked side panel, collapsed-rail placeholders, and tooltips now flip to the right-to-left reading side instead of keeping left-facing artifacts.
- Preview task-list checkboxes now expose an accessible name ("Open task" / "Completed task") instead of an anonymous checkbox for screen readers.
- Docked right-hand panels (Portal, Git, MCP, quick capture, note history) now reserve their real 720px dock width instead of a blanket 480px: they no longer covered the inspector and part of the editor, and the rails share the squeeze so the editor keeps a usable column whenever a dock is open.
- Unified the top bar into a single row: the mode strip, command search, and quick actions no longer wrap into three stacked sub-bars below 1500px (54px tall at every desktop width instead of 166px); sections compress in priority order and the top bar stays a single row.
- Primary top-bar navigation can no longer shrink into an invisible internal scroller: the workspace-mode strip keeps its full width (all five modes always reachable), while redundant lower-priority controls yield at tight widths — the Publish quick-launch icon (still available via the Publish mode and command palette), the MCP status pill (still in the footer subsystem toggles and settings), the vault badge (repeated by the switcher and status footer), and the "Workspaces" switcher label.
- Every modal dialog now dismisses with Escape: the Frontmatter inspector and theme customizer were the only surfaces that ignored it, leaving keyboard users trapped with only a mouse-selectable close button.
- Removed the duplicate "Open vault" icon button inside the workspace switcher (the top bar's "Open Vault" action and the select's "Open another vault…" option already open the same dialog).
- Publish Center no longer prints the format twice per profile ("HTMLHTML", "PDFPDF"); the format chip now appears only when it adds information beyond the profile label.
- The store panel's Plugins/MCP/Features/Layouts tab strip wraps instead of scrolling behind a thin scrollbar, matching every other segmented control in the app.
- The vault name badge and "Open Vault" label now ellipsize or collapse to icon-only instead of wrapping the top bar onto a second line.
- Fixed docked side panels (git, MCP, settings, knowledge) rendering beneath the sticky top bar: the dock now starts below the bar and its header and tabs are always reachable; visual baselines and README captures were regenerated for the corrected geometry.
- Smoothed the typing path: word counting no longer allocates a word array per keystroke, draft stats and citation extraction render from deferred draft values, glass blur tiers were lightened (16px default), and reduced-transparency now strips modal and palette backdrop blurs as well.
- Resolved the 2026-08-30 forensic review findings: OAuth stateless-probe handling, daemon outside-lock read-only scans, truthful export-history running state, chrome preference persistence and validation, top-bar i18n coverage, reduced-transparency and resize coalescing, portable Playwright web servers, a container gate that executes the contract suite, and worktree-proof source-test and version walkers.

### Changed (behavior that may affect existing vaults)
- **Vault scan no longer hides notes under `target/` and `dist/`.** Only unambiguous tool directories (`.git`, `.scriptor`, `.obsidian`, `.trash`, `node_modules`) are excluded from the recursive scan and incremental watcher. If you kept authored `.md` notes under a `target/` or `dist/` folder, they are now indexed, searchable, and resolvable again; conversely, a genuine build cache inside the vault will again generate scan/watcher activity.
- **Path-portability restrictions are now enforced on Windows only.** NTFS alternate-data-stream aliases (`note.md::$DATA`), reserved device names (`CON`, `NUL`, `AUX`, `COM1..9`, `LPT1..9`, `CLOCK$`), and trailing dots/spaces are rejected when running on Windows (where they are unsafe). On Unix/macOS these are legal file names and are no longer rejected, so notes titled e.g. `Meeting: notes.md` work again. Vaults intended to sync to Windows should still prefer Windows-safe names.
- **Save CAS treats a blank expected-content-hash as "no precondition".** An empty/whitespace expected hash no longer fails a create-new save; callers that genuinely require the note to be absent pass the `<missing>` sentinel, and a real hash against a missing file is still rejected (to avoid resurrecting a concurrently deleted note).
- **MCP mutation-audit verification now anchors the oldest retained segment.** Because segment rotation prunes the oldest file, the head record of the remaining oldest segment legitimately references a pruned predecessor; verification no longer misreports that as a fork/tamper, while every retained record's own hash and all later links are still checked.

- **A rename no longer overwrites a destination that appeared mid-transaction.** The create-only
  write of the renamed note now carries the `<missing>` sentinel, so a note created at the target
  path after the dry-run collision check fails the rename instead of being replaced by it.
## 1.0.7 — 2026-08

### Fixed
- Made verified production releases publish automatically after the immutable exact-commit CI, packaging, quality, provenance, SBOM, checksum, and evidence checks pass; no protected-environment approval wait remains in the release path.

## 1.0.6 — 2026-08

### Fixed
- Removed a stale post-tag `release-smoke` assertion from the unified release-evidence graph; it now validates the complete declared source-bound quality gate, allowing verified installer publication after the protected exact-commit CI checks pass.

## 1.0.5 — 2026-08

### Fixed
- Moved platform-specific release smoke and visual baseline checks to the protected exact-commit CI gate, preventing Linux post-tag runners from requiring Windows tooling or absent Linux snapshot baselines.

## 1.0.4 — 2026-08

### Fixed
- Avoided re-running the protected exact-commit CI Rust suite after tagging, so hosted-runner interruptions cannot prevent the remaining source-bound release checks from publishing verified installers.

## 1.0.3 — 2026-08

### Fixed
- Made release-quality verification portable across hosted operating systems, synchronized the MCP runtime version with the canonical release version, and provisioned the debug-only daemon credential required by headless release checks.

## 1.0.2 — 2026-08

### Fixed
- Restored the onboarding tour's primary-action contrast so the release accessibility audit meets WCAG AA.
- Reworked the footer as a compact, expandable status dock. At intermediate widths and saved zoom levels, the write area, vault, and inspector now reflow without overlapping or escaping the viewport.
- Restored the original tile-built Scriptor mark and made its gradients follow the active theme.
- Screenshot capture now waits for fonts, images, lazy panels, previews, and layout to settle, and fails when loading or degraded states remain. Updated the README with current captures.
- Fixed Windows release smoke checks by avoiding a rebuild of the running `xtask` executable and launching package-manager `.cmd` shims correctly.
- Wired the existing template picker and Obsidian importer into the vault menu and command system; replaced the sidebar's unbounded template list with a searchable, keyboard-complete picker.
- Made the inspector store the canonical runtime surface for plugin consent, MCP mode/audit, subsystem hibernation, and workspace layout presets; clarified that the separate palette center controls built-in modules and themes, with a direct route to the runtime marketplace.
- Reduced the recorded initial renderer graph from 442,797 to 427,547 gzip bytes (−3.4%) by deferring the runtime store, built-in module/palette center, Reader, template picker, and Obsidian importer until first use; remote marketplace fetching now waits for the store to open, and store tabs/cards remain navigable at high text zoom.
- Added keyboard-complete, viewport-bounded top-bar customization, including Escape focus restoration and resize, scroll, and high-zoom handling. The Support Scriptor action now uses a filled red heart.
- Corrected the support panel's AGPL license text and replaced its vague donation copy with direct labels and instructions.
- Made plugin installer profiles publish one coherent state transition, preserve third-party plugins, report the actual active preset, serialize native persistence, restore temporary theme previews on close, and remain usable at narrow widths and reduced motion.
- Kept PDF/EPUB documents visible when annotation metadata fails, and removed an invalid empty `tablist` that blocked the axe WCAG gate.
- Hardened the unstaged native/indexer work: authorization capacity now fails explicitly, Google resource IDs are bounded, task filters stay parameterized, v8→v9 alias migration is truly idempotent, wikilink resolution reuses the index cache, and note saves avoid redundant reads.
- Made generated Rust operation catalogs `rustfmt`-stable so contract generation and the workspace formatting gate can remain green together; normalized the existing Rust formatting drift.
- Made release timeout probes tolerate slower PowerShell startup while still proving recursive cleanup, and excluded both functional and visual browser build outputs from lint and Git.
- Enforced the vault-backed `scriptor.gmail-manager` capability at every native Gmail command, including read/auth operations, so a disabled optional plugin cannot be invoked directly through the renderer boundary.
- Raised Light Modern warning-accent and Solarized Dark body-text contrast above the WCAG UI/text floors and added catalog-wide contrast regression coverage.
- Added an incubating native Gmail bridge for message listing, reading, label transitions, trash, and sending. OAuth uses the existing PKCE/keychain integration and every mailbox mutation is native-authorized; the unhandled plugin catalog/UI exposure remains withheld until a real manager surface is composed.
- Preserved spellcheck after the locale catalog was narrowed: previously saved unavailable locales now normalize and persist to the shipped `en-US` dictionary instead of leaving the selector blank and spellcheck empty.
- Added local recovery boundaries for the newly deferred overlays, so a failed lazy chunk can be dismissed without taking down the writing workspace.
- Made the lightweight archive CLI reject missing option values and unknown flags through its normal error path with a nonzero exit code, rather than exposing an uncaught Node exception.
- Reduced the initial renderer bundle from 505,913 to 442,797 gzip bytes (−12.4%) by deferring six conditionally-mounted overlays (writing targets, conflict resolver, cheatsheet, onboarding tour, support, perf HUD) behind `lazy()` boundaries — chart.js no longer loads at startup and is fetched only when the writing-targets panel opens; panel code follows the existing `lazyPanels` + `Suspense` + `PanelFallback` conventions.
- Advertised spellcheck locales now match shipped dictionary assets: the locale picker no longer offers ten locales whose Hunspell `.dic` files do not exist (silent empty word sets), and a new dependency-free contract gate fails the build if `LOCALE_MAP` ever advertises an asset missing from `public/dictionaries/`.
- Ported the packaging archive builder from Python to dependency-free Node (`scripts/packaging/zip-lite.mjs`): excluded dependency/build trees are pruned during traversal instead of enumerated-then-filtered, output archives are now byte-for-byte reproducible (fixed DOS timestamps), and the packaging gate no longer requires Python on the host.
- Removed stale root-level duplicates with zero references (`export-theme.css`, `dictionaries/en_US.dic` — the live copies live in `public/` and `crates/export-runner/assets/`), the served-purpose `fix_lint.py` scratch script, a stray GitHub-404 log, and six empty unreferenced scratch directories.
- Bound daemon-sidecar staging to source identity: local builds are the default, GitHub downloads require an immutable tag matching VERSION plus a version handshake, and every staging writes a SHA-256 receipt; packaged smoke now hard-fails on missing installers, sidecar, or receipt.
- Removed quadratic paths from vault-health diagnostics (per-link index rebuilds and per-asset note rereads) and made incremental indexing skip whole-vault bibliography scans and no-op link updates; task queries fetch tags in bounded batches instead of one query per task.
- Renamed the mislabeled startup benchmark to scan_single_iter_ms so the two-second cold-shell target is no longer claimed by a vault-scan metric.
- Hardened the validation container: base image pinned by digest, Rust toolchain pinned to 1.96.0, and no pipe-to-shell installer.
- Added nightly 5k and weekly 25k performance trend workflows above the mandatory 1k PR gate.
- scriptor-daemon now reports its version via --version for release identity checks.
- Fixed a Git-panel regression where the initial status fetch issued during vault open was discarded as stale, leaving status content empty, commits blocked, and conflicts undetectable; status is now stored per vault so open-flow responses can never be lost or leak across vault switches.
- Normalized Rust formatting drift across publish-runner, capture, indexer, and desktop publish commands, and added a rustfmt workspace check to CI so the documented formatting gate is actually enforced.
- Excluded the Playwright E2E build output directory from ESLint and Git so running browser suites before lint no longer floods the warning-zero gate with minified-bundle errors.
- Stopped tracking generated fixture-vault index caches and excluded them from Git so test and benchmark runs no longer leave binary churn in the working tree.
- Removed the stale pre-Git remediation board from the shipped tree and pointed the product-baseline document at the authoritative VERSION file instead of a pinned number.
- Prevented E2E editor fault injection from leaking into desktop builds by rejecting test-only markers in production assets and clearing inherited E2E mode during screenshot-to-desktop builds.
- Made the editor render fallback recover Monaco crashes into the supported CodeMirror editor instead of retrying the same failing engine loop.
- Made Cargo lockfile validation independent of Windows CRLF checkout normalization, so source and governance gates use the same semantics locally and in CI.
- Added behavioral loopback coverage for capture HTTP responses and strengthened HTML-to-Markdown table assertions after dependency upgrades.
- Made search cancellation clear its loading state, protected native Canvas template failures from being reported as successful local insertions, and restored full modal semantics to Canvas.
- Prevented workspace shortcuts from intercepting keyboard interaction inside native select controls.
- Updated release kickoff concurrency so a newer explicit request can replace an unapproved stale request; missing Rust evidence artifacts now fail CI visibly.
- Standardized local release scripts on PowerShell 7 and documented browser-driver requirements for the axe gate.
- Hardened local Starlight publishing around a server-derived plan, explicit `publish: true` opt-in, stale-hash checks, managed-only deletion, atomic writes, symlink/path confinement, output-drift repair, and native one-time authorization.
- Corrected FTS5 body snippets and BM25 column weighting, and removed the phantom ranked-search Tauri call from Smart Collections in favor of the implemented DQL engine.
- Serialized desktop Git mutations and bounded the reusable native Git mutation queue.
- Fenced vault switches behind active native command leases; serialized overlapping opens; and prevented stale editor, workspace, session, Git, Canvas, plugin-state, and preset completions from replacing a newer vault's state.
- Made vault JSON history/recent updates cross-process safe, hardened watcher replacement, and moved native Git execution and conflict writes through bounded, atomic platform boundaries.
- Closed Google Calendar disconnect authorization, restored the renderer/native bridge boundary, and removed unreachable incubating embeddings from the default desktop product graph.
- Corrected workspace package declarations/lock metadata, Tauri command contracts, plugin Rust backend identities, and source-test discovery so hidden dependency and phantom-command drift fails fast.
- Removed the unimplemented Zotero-sync product claim; the standalone connector now validates credentials at Zotero's current-key endpoint, confines credentials to the official HTTPS API origin, and does not write arbitrary vault paths.
- Reconciled release documentation with the intentional unsigned-but-attested upstream installer policy.
- Added browser regressions for horizontal and vertical workspace containment, full-width dock composition, dock disclosure semantics, and exclusive write/inspector panes at 200% app zoom; regenerated the reviewed documentation screenshots.
- Added browser coverage for template and Obsidian entry points, interactive store feature/layout controls, and four-section store navigation at 200% text zoom.
- Added browser regressions for top-bar customization at narrow/high-text-zoom layouts, toolbar popover focus, the support-heart treatment, and Reader availability when annotations cannot load; added source tests for atomic plugin-profile derivation and preservation of unknown plugins.
- Added artifact-level regression coverage proving production bundle validation rejects compiled E2E editor crash hooks.
- Added dependency-free contracts for publishing, authorization, Git serialization, workspace boundaries, Tauri command registration, Cargo lock consistency, plugin backend resolution, and complete lightweight test ownership.

## 1.0.1 — 2026-08

### Fixed
- Installed `xdg-utils` in the Linux release environment and prepared the 1.0.1 release.

## 1.0.0 — 2026-08-17

Scriptor 1.0 is the current, single-schema product baseline.

- Plugin capability decisions are vault-backed and enforced by native, daemon, and MCP boundaries.
- Canvas documents use canonical, collision-free file names.
- Browser UI state uses the current versioned envelope only; legacy local-storage formats are rejected and quarantined.
- The release pipeline produces immutable, source-bound artifacts with checksums, SBOMs, receipts, and attestations.
- Historical change entries and migration narratives are intentionally not part of the v1 product contract.
