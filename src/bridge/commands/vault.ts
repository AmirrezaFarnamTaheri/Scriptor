import { invoke } from '@tauri-apps/api/core'

import type {
  DailyNotePlan,
  LintApplyOutput,
  LinkRewriteApplyOutput,
  LinkRewritePreview,
  NoteDocument,
  OpenVaultOutput,
  RecentNoteEntry,
  RenameNoteApplyOutput,
  RenameNoteDryRunOutput,
  SaveNoteOutput,
  ScannedEntry,
  VaultConfig,
  VaultHealthDiagnostics,
  VaultHealthReport,
  VaultSnippet,
  ViewNoteHit,
  PublishCandidate,
  StarlightPublishPlanOutput,
  StarlightPublishApplyOutput,
} from '../../types/vault'
import { requireNative } from '../native.ts'
import { authorizeSensitiveOperation } from './authorization.ts'
import { runVaultRestoreWithOutcomeBoundary, validateVaultRestoreResult } from '../../lib/restoreOutcome.ts'
import { parseVaultHealthDiagnostics, parseVaultHealthReport } from '../../types/vaultValidators'

// Tauri invokes may run concurrently. Preserve caller order here so a slow
// earlier open cannot finish after a later selection and replace its session.
let vaultOpenTail: Promise<void> = Promise.resolve()

export async function vaultOpen(rootPath: string): Promise<OpenVaultOutput> {
  requireNative()
  const open = vaultOpenTail.then(() => invoke<OpenVaultOutput>('vault_open', { rootPath }))
  vaultOpenTail = open.then(
    () => undefined,
    () => undefined,
  )
  return open
}

export async function vaultScan(): Promise<ScannedEntry[]> {
  requireNative()
  return invoke<ScannedEntry[]>('vault_scan')
}

export async function vaultReadNote(path: string, expectedVaultId: string | null | undefined): Promise<NoteDocument> {
  requireNative()
  return invoke<NoteDocument>('vault_read_note', { path, expectedVaultId: expectedVaultId ?? null })
}

export async function vaultSaveNote(
  path: string,
  markdown: string,
  expectedContentHash?: string,
  dryRun?: boolean,
  expectedVaultId?: string,
): Promise<SaveNoteOutput> {
  requireNative()
  return invoke<SaveNoteOutput>('vault_save_note', {
    path,
    markdown,
    expectedContentHash: expectedContentHash ?? null,
    dryRun: dryRun ?? false,
    expectedVaultId: expectedVaultId ?? null,
  })
}

export async function vaultListRecentNotes(limit: number, expectedVaultId: string): Promise<RecentNoteEntry[]> {
  requireNative()
  return invoke<RecentNoteEntry[]>('vault_list_recent_notes', { expectedVaultId, limit })
}

export async function vaultRecordRecentNote(path: string, expectedVaultId: string): Promise<RecentNoteEntry[]> {
  requireNative()
  return invoke<RecentNoteEntry[]>('vault_record_recent_note', { expectedVaultId, path })
}

export async function vaultDeleteNote(
  path: string,
  expectedContentHash?: string,
  expectedVaultId?: string,
): Promise<{ path: string; deleted: boolean }> {
  requireNative()
  const authorizationToken = await authorizeSensitiveOperation('delete_note', path)
  return invoke<{ path: string; deleted: boolean }>('vault_delete_note', {
    expectedVaultId,
    path,
    authorizationToken,
    expectedContentHash: expectedContentHash ?? null,
  })
}

export async function vaultLoadConfig(expectedVaultId?: string | null): Promise<VaultConfig> {
  requireNative()
  return invoke<VaultConfig>('vault_load_config', { expectedVaultId: expectedVaultId ?? null })
}

export async function vaultSaveConfig(config: VaultConfig, expectedVaultId?: string | null): Promise<void> {
  requireNative()
  await invoke('vault_save_config_cmd', { config, expectedVaultId: expectedVaultId ?? null })
}

export async function vaultPlanDailyNote(date?: string): Promise<DailyNotePlan> {
  requireNative()
  return invoke<DailyNotePlan>('vault_plan_daily_note', { date: date ?? null })
}

export async function vaultSaveSnippets(snippets: VaultSnippet[], expectedVaultId?: string | null): Promise<void> {
  requireNative()
  await invoke('vault_save_snippets', { snippets, expectedVaultId: expectedVaultId ?? null })
}

export async function vaultLoadTemplate(templatePath: string): Promise<string> {
  requireNative()
  return invoke<string>('vault_load_template', { templatePath })
}

export async function vaultBuildNoteMarkdown(
  title: string,
  noteType?: string | null,
  templateBody?: string | null,
): Promise<string> {
  requireNative()
  return invoke<string>('vault_build_note_markdown', {
    title,
    noteType: noteType ?? null,
    templateBody: templateBody ?? null,
  })
}

export async function vaultRenameDryRun(
  fromPath: string,
  toPath: string,
  updateLinks: boolean,
): Promise<RenameNoteDryRunOutput> {
  requireNative()
  return invoke<RenameNoteDryRunOutput>('vault_rename_dry_run', { fromPath, toPath, updateLinks })
}

export async function vaultRenameApply(
  fromPath: string,
  toPath: string,
  updateLinks: boolean,
  expectedSourceHash?: string,
  expectedVaultId?: string | null,
): Promise<RenameNoteApplyOutput> {
  requireNative()
  return invoke<RenameNoteApplyOutput>('vault_rename_apply', {
    expectedVaultId,
    fromPath,
    toPath,
    updateLinks,
    expectedSourceHash: expectedSourceHash ?? null,
  })
}

export async function vaultRenameTagDryRun(oldTag: string, newTag: string): Promise<LinkRewritePreview> {
  requireNative()
  return invoke<LinkRewritePreview>('vault_rename_tag_dry_run', { oldTag, newTag })
}

export async function vaultRenameTagApply(oldTag: string, newTag: string): Promise<LinkRewriteApplyOutput> {
  requireNative()
  return invoke<LinkRewriteApplyOutput>('vault_rename_tag_apply', { oldTag, newTag })
}

export async function vaultRenameSectionDryRun(
  notePath: string,
  oldSection: string,
  newSection: string,
  updateHeading: boolean,
): Promise<LinkRewritePreview> {
  requireNative()
  return invoke<LinkRewritePreview>('vault_rename_section_dry_run', {
    notePath,
    oldSection,
    newSection,
    updateHeading,
  })
}

export async function vaultRenameSectionApply(
  notePath: string,
  oldSection: string,
  newSection: string,
  updateHeading: boolean,
): Promise<LinkRewriteApplyOutput> {
  requireNative()
  return invoke<LinkRewriteApplyOutput>('vault_rename_section_apply', {
    notePath,
    oldSection,
    newSection,
    updateHeading,
  })
}

export async function vaultRenameBlockDryRun(
  notePath: string,
  oldBlock: string,
  newBlock: string,
  updateAnchor: boolean,
): Promise<LinkRewritePreview> {
  requireNative()
  return invoke<LinkRewritePreview>('vault_rename_block_dry_run', {
    notePath,
    oldBlock,
    newBlock,
    updateAnchor,
  })
}

export async function vaultRenameBlockApply(
  notePath: string,
  oldBlock: string,
  newBlock: string,
  updateAnchor: boolean,
): Promise<LinkRewriteApplyOutput> {
  requireNative()
  return invoke<LinkRewriteApplyOutput>('vault_rename_block_apply', {
    notePath,
    oldBlock,
    newBlock,
    updateAnchor,
  })
}

export async function vaultHealth(): Promise<VaultHealthReport> {
  requireNative()
  const payload = await invoke<string>('vault_health')
  return parseVaultHealthReport(payload)
}

export async function vaultHealthDiagnostics(expectedVaultId: string): Promise<VaultHealthDiagnostics> {
  requireNative()
  const payload = await invoke<string>('indexer_health_diagnostics', { expectedVaultId })
  return parseVaultHealthDiagnostics(payload)
}

export async function vaultLintFix(vaultId: string): Promise<LintApplyOutput> {
  requireNative()
  const authorizationToken = await authorizeSensitiveOperation('apply_bulk_fix', vaultId)
  return invoke<LintApplyOutput>('vault_lint_fix', { authorizationToken })
}

export async function vaultLoadSnippets(expectedVaultId: string): Promise<VaultSnippet[]> {
  requireNative()
  return invoke<VaultSnippet[]>('vault_load_snippets', { expectedVaultId })
}

export async function vaultListViewNotes(filterJson: string, expectedVaultId?: string | null): Promise<ViewNoteHit[]> {
  requireNative()
  return invoke<ViewNoteHit[]>('vault_list_view_notes', { filterJson, expectedVaultId })
}

/** Request a bounded, path-keyset page from the native indexed view evaluator. */
export async function vaultListViewNotesPage(
  filterJson: string,
  afterPath: string | null = null,
  pageSize = 201,
  expectedVaultId?: string | null,
): Promise<ViewNoteHit[]> {
  requireNative()
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 201) {
    throw new Error('Database page size must be between 1 and 201.')
  }
  // Unknown native input is verified by selectDatabasePage at the caller.
  return invoke<ViewNoteHit[]>('vault_list_view_notes', { filterJson, afterPath, pageSize, expectedVaultId })
}

export interface StatsHistoryEntry {
  date: string
  words: number
}

export async function vaultReadStatsHistory(): Promise<StatsHistoryEntry[]> {
  requireNative()
  return invoke<StatsHistoryEntry[]>('vault_read_stats_history')
}

export async function vaultAppendStatsHistory(date: string, words: number): Promise<StatsHistoryEntry[]> {
  requireNative()
  return invoke<StatsHistoryEntry[]>('vault_append_stats_history', { date, words })
}

export interface PersistedActivityEntry {
  id: string
  ts: number
  kind: string
  message: string
  detail?: string | null
}

export async function vaultReadActivityLog(limit = 100): Promise<PersistedActivityEntry[]> {
  requireNative()
  return invoke<PersistedActivityEntry[]>('vault_read_activity_log', { limit })
}

export async function vaultAppendActivityLog(entry: PersistedActivityEntry): Promise<void> {
  requireNative()
  await invoke('vault_append_activity_log', {
    id: entry.id,
    ts: entry.ts,
    kind: entry.kind,
    message: entry.message,
    detail: entry.detail ?? null,
  })
}

export interface WorkspaceSessionPayload {
  version: number
  active_path: string | null
  open_tabs: Array<{ path: string; pinned: boolean }>
  collapsed_folders: Record<string, boolean>
  sidebar_view?: string | null
}

export async function vaultReadWorkspaceSession(): Promise<WorkspaceSessionPayload> {
  requireNative()
  return invoke<WorkspaceSessionPayload>('vault_read_workspace_session')
}

export async function vaultSaveWorkspaceSession(
  session: WorkspaceSessionPayload,
  expectedVaultId?: string | null,
): Promise<void> {
  requireNative()
  await invoke('vault_save_workspace_session', { session, expectedVaultId: expectedVaultId ?? null })
}

export interface NoteHistoryRevision {
  id: string
  saved_at: string
  content_hash: string
  word_count: number
  preview: string
}

export async function vaultListNoteHistory(path: string, expectedVaultId?: string | null): Promise<NoteHistoryRevision[]> {
  requireNative()
  return invoke<NoteHistoryRevision[]>('vault_list_note_history', { path, expectedVaultId: expectedVaultId ?? null })
}

export async function vaultReadNoteHistoryRevision(path: string, revisionId: string, expectedVaultId: string): Promise<string> {
  requireNative()
  if (!expectedVaultId?.trim()) {
    throw new Error('History read vault identity is required')
  }
  return invoke<string>('vault_read_note_history_revision', { path, revisionId, expectedVaultId })
}

export async function vaultRestoreNoteHistoryRevision(
  path: string,
  revisionId: string,
  expectedVaultId: string,
  expectedRevisionHash: string,
  expectedCurrentHash: string,
  isRestoreStillSafe?: () => boolean,
  onNativeSubmission?: () => void,
): Promise<SaveNoteOutput> {
  requireNative()
  const authorizationToken = await authorizeSensitiveOperation('restore_history', path)
  // The user can keep editing while the OS authorization dialog is open.
  // Never start a destructive native operation using approval from an older draft.
  if (isRestoreStillSafe && !isRestoreStillSafe()) {
    throw new Error('The active note changed during authorization. Save your draft and review the revision again.')
  }
  // A native call may commit even when its transport reply is lost.
  // Notify the owner only after authorization and the late draft guard.
  onNativeSubmission?.()
  return invoke<SaveNoteOutput>('vault_restore_note_history_revision', {
    path,
    revisionId,
    authorizationToken,
    expectedVaultId,
    expectedRevisionHash,
    expectedCurrentHash,
  })
}

export async function vaultFrontmatterSet(
  path: string,
  field: string,
  value: string,
  expectedContentHash?: string,
  expectedVaultId?: string,
): Promise<{ path: string; field: string; value: string | null; markdown: string }> {
  requireNative()
  return invoke('vault_frontmatter_set', { path, field, value, expectedContentHash: expectedContentHash ?? null, expectedVaultId: expectedVaultId ?? null })
}

export async function vaultPublishPlanStarlight(outputPath: string, expectedVaultId?: string): Promise<StarlightPublishPlanOutput> {
  requireNative()
  return invoke<StarlightPublishPlanOutput>('vault_publish_plan_starlight', { outputPath, expectedVaultId: expectedVaultId ?? null })
}

export async function vaultPublishApplyStarlight(
  outputPath: string,
  toWrite: PublishCandidate[],
  toDelete: string[],
  expectedVaultId?: string,
): Promise<StarlightPublishApplyOutput> {
  requireNative()
  const authorizationScope = `${outputPath} • ${toWrite.length} write(s) • ${toDelete.length} deletion(s)`
  const authorizationToken = await authorizeSensitiveOperation('publish_site', authorizationScope)
  return invoke<StarlightPublishApplyOutput>('vault_publish_apply_starlight', {
    outputPath,
    toWrite,
    toDelete,
    authorizationToken,
    expectedVaultId: expectedVaultId ?? null,
  })
}

export async function pickVaultFolder(): Promise<string | null> {
  requireNative()
  const { open } = await import('@tauri-apps/plugin-dialog')
  const selection = await open({ directory: true, multiple: false, title: 'Open Markdown Vault' })
  if (selection === null) return null
  return Array.isArray(selection) ? selection[0] ?? null : selection
}

export interface VaultBackupEntry {
  name: string
  path: string
  created_at: string
  size_bytes: number
  storage_kind: 'local_snapshot' | 'external_backup'
  verified: boolean
}

export async function vaultCreateBackup(backupPath?: string): Promise<VaultBackupEntry> {
  requireNative()
  const scope = backupPath?.trim() || 'local-snapshot'
  const authorizationToken = await authorizeSensitiveOperation('create_backup', scope)
  return invoke<VaultBackupEntry>('vault_create_backup', {
    backupPath: backupPath?.trim() || null,
    authorizationToken,
  })
}

const BACKUP_LIST_TIMEOUT_MS = 30_000

export async function vaultListBackups(backupPath?: string): Promise<VaultBackupEntry[]> {
  requireNative()
  let timeoutId: ReturnType<typeof setTimeout> | undefined
  try {
    // A read-only native request may never reply (for example, a disconnected
    // external backup folder). Bound it so a failed-create reconciliation can
    // release the UI mutex; the underlying native read is not a write retry.
    return await Promise.race([
      invoke<VaultBackupEntry[]>('vault_list_backups', { backupPath: backupPath ?? null }),
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => {
          reject(new Error('Backup inventory request timed out. Check the folder and retry the listing.'))
        }, BACKUP_LIST_TIMEOUT_MS)
      }),
    ])
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId)
  }
}

export interface VaultRestoreResult {
  /** Terminal status of the replacement; use this rather than inferring from an error. */
  status: VaultRestoreStatus
  message: string
}

/**
 * Mirrors the native `VaultRestoreStatus` (kebab-case is pinned by a native
 * serialization test). Only `rolled-back` is safe to resume editor persistence
 * over. `committed-ready` is the only status whose vault session was freshly
 * opened on the restored tree, so it alone may run the restored lifecycle;
 * `committed-needs-reopen` and `recovery-required` leave a pre-restore session
 * in place and must wait for a vault reopen.
 */
export type VaultRestoreStatus =
  | 'rolled-back'
  | 'recovery-required'
  | 'committed-needs-reopen'
  | 'committed-ready'

export async function vaultRestoreBackup(backupName: string, backupPath?: string): Promise<VaultRestoreResult> {
  requireNative()
  return runVaultRestoreWithOutcomeBoundary(
    () => authorizeSensitiveOperation('restore_backup', backupName),
    async (authorizationToken) => validateVaultRestoreResult(await invoke<unknown>('vault_restore_backup', {
      backupName,
      backupPath: backupPath ?? null,
      authorizationToken,
    })),
  )
}

export async function vaultDeleteBackup(
  backupName: string,
  backupPath?: string,
  onNativeSubmission?: () => void,
): Promise<void> {
  requireNative()
  const authorizationToken = await authorizeSensitiveOperation('delete_backup', backupName)
  // Distinguish pre-submit approval denial from a native reply that may have
  // been lost after durable deletion. The native broker remains authoritative.
  onNativeSubmission?.()
  await invoke('vault_delete_backup', {
    backupName,
    backupPath: backupPath ?? null,
    authorizationToken,
  })
}

export interface ObsidianImportOptions {
  convertWikilinks?: boolean
  importAttachments?: boolean
  preserveFrontmatter?: boolean
}

export interface ObsidianImportResult {
  notesImported: number
  attachmentsImported: number
  skippedFiles: number
  errors: string[]
  importedPaths: string[]
}

export async function vaultDetectObsidian(obsidianPath: string): Promise<boolean> {
  requireNative()
  return invoke<boolean>('vault_detect_obsidian', { obsidianPath })
}

export async function vaultImportObsidian(
  obsidianPath: string,
  expectedVaultId: string,
  options?: ObsidianImportOptions,
): Promise<ObsidianImportResult> {
  // A queued authorization can resume after the user switches vaults.
  // Never authorize or dispatch an import without its initiating owner.
  if (typeof expectedVaultId !== 'string' || !expectedVaultId.trim()) {
    throw new Error('Open a vault before importing.')
  }
  requireNative()
  const authorizationToken = await authorizeSensitiveOperation('import_vault', obsidianPath)
  return invoke<ObsidianImportResult>('vault_import_obsidian', {
    obsidianPath,
    convertWikilinks: options?.convertWikilinks ?? true,
    importAttachments: options?.importAttachments ?? true,
    preserveFrontmatter: options?.preserveFrontmatter ?? true,
    authorizationToken,
    expectedVaultId,
  })
}

/**
 * Export the vault audit log as a string.
 * @param format  'json' (default) or 'csv'
 */
export async function vaultExportAuditLog(format: 'json' | 'csv' = 'json'): Promise<string> {
  requireNative()
  return invoke<string>('vault_export_audit_log', { format })
}
