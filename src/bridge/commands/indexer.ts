import { invoke } from '@tauri-apps/api/core'

import type {
  BacklinkHit,
  BibliographyEntry,
  GraphQueryOutput,
  IncrementalIndexSummary,
  KnowledgeNoteSummary,
  NoteIndexSummary,
  RebuildSummary,
  RecentFileHit,
  SearchHit,
  TagSummary,
  TaggedNote,
  UnresolvedLinkTarget,
  WikilinkResolution,
} from '../../types/vault'
import { requireNative } from '../native.ts'

export async function indexerRebuild(expectedVaultId: string | null): Promise<RebuildSummary> {
  requireNative()
  if (!expectedVaultId) throw new Error('Open a vault before rebuilding the index.')
  return invoke<RebuildSummary>('indexer_rebuild', { expectedVaultId })
}

export async function indexerUpdateNote(path: string, expectedVaultId: string): Promise<boolean> {
  requireNative()
  return invoke<boolean>('indexer_update_note', { path, expectedVaultId })
}

export async function indexerApplyFilesystemChanges(paths: string[], expectedVaultId: string): Promise<IncrementalIndexSummary> {
  requireNative()
  return invoke<IncrementalIndexSummary>('indexer_apply_filesystem_changes', { paths, expectedVaultId })
}

export async function indexerSearch(query: string, limit: number, expectedVaultId: string): Promise<SearchHit[]> {
  requireNative()
  return invoke<SearchHit[]>('indexer_search', { query, limit, expectedVaultId })
}

export async function indexerListTags(expectedVaultId: string): Promise<TagSummary[]> {
  requireNative()
  return invoke<TagSummary[]>('indexer_list_tags', { expectedVaultId })
}

export async function indexerNotesForTag(tag: string, expectedVaultId: string): Promise<TaggedNote[]> {
  requireNative()
  return invoke<TaggedNote[]>('indexer_notes_for_tag', { expectedVaultId, tag })
}

export async function indexerListBibliography(expectedVaultId: string): Promise<BibliographyEntry[]> {
  requireNative()
  return invoke<BibliographyEntry[]>('indexer_list_bibliography', { expectedVaultId })
}

export async function indexerResolveWikilink(target: string, expectedVaultId: string): Promise<WikilinkResolution> {
  requireNative()
  return invoke<WikilinkResolution>('indexer_resolve_wikilink', { expectedVaultId, target })
}

export async function indexerListOrphans(expectedVaultId: string): Promise<KnowledgeNoteSummary[]> {
  requireNative()
  return invoke<KnowledgeNoteSummary[]>('indexer_list_orphans', { expectedVaultId })
}

export async function indexerListDeadEnds(expectedVaultId: string): Promise<KnowledgeNoteSummary[]> {
  requireNative()
  return invoke<KnowledgeNoteSummary[]>('indexer_list_dead_ends', { expectedVaultId })
}

export async function indexerListUnresolvedTargets(expectedVaultId: string): Promise<UnresolvedLinkTarget[]> {
  requireNative()
  return invoke<UnresolvedLinkTarget[]>('indexer_list_unresolved_targets', { expectedVaultId })
}

export async function indexerBacklinks(path: string, expectedVaultId: string): Promise<BacklinkHit[]> {
  requireNative()
  return invoke<BacklinkHit[]>('indexer_backlinks', { path, expectedVaultId })
}

export async function indexerGraph(focusPath: string | undefined, depth: number, expectedVaultId: string | undefined): Promise<GraphQueryOutput> {
  requireNative()
  if (!expectedVaultId) throw new Error('Open a vault to load the graph.')
  return invoke<GraphQueryOutput>('indexer_graph', { focusPath: focusPath ?? null, depth, expectedVaultId })
}

export interface GraphTraverseStep {
  path: string
  depth: number
  parent_path?: string | null
  via?: string | null
}

export async function indexerTraverseGraph(focusPath: string, depth: number, expectedVaultId: string): Promise<GraphTraverseStep[]> {
  requireNative()
  return invoke<GraphTraverseStep[]>('indexer_traverse_graph', { expectedVaultId, focusPath, depth })
}

export async function indexerListRecentFiles(limit: number, expectedVaultId: string): Promise<RecentFileHit[]> {
  requireNative()
  return invoke<RecentFileHit[]>('indexer_list_recent_files', { expectedVaultId, limit })
}

export async function indexerRecordRecentAccess(path: string, expectedVaultId: string): Promise<void> {
  requireNative()
  return invoke<void>('indexer_record_recent_access', { expectedVaultId, path })
}

export async function indexerExecuteDql(
  query: string,
  expectedVaultId: string | null | undefined,
): Promise<Array<{ path: string; title: string; snippet: string }>> {
  requireNative()
  if (!expectedVaultId) throw new Error('Open a vault to run this query.')
  return invoke('indexer_execute_dql', { query, expectedVaultId })
}

export async function indexerEvaluateView(filterJson: string, path: string, expectedVaultId: string): Promise<boolean> {
  requireNative()
  return invoke<boolean>('indexer_evaluate_view', { expectedVaultId, filterJson, path })
}

export async function indexerListNoteSummaries(expectedVaultId: string): Promise<NoteIndexSummary[]> {
  requireNative()
  return invoke<NoteIndexSummary[]>('indexer_list_note_summaries', { expectedVaultId })
}

export async function indexerListInbox(period: string | undefined, expectedVaultId: string): Promise<NoteIndexSummary[]> {
  requireNative()
  return invoke<NoteIndexSummary[]>('indexer_list_inbox', { expectedVaultId, period: period ?? null })
}

export interface NoteMetaHit {
  path: string
  title: string | null
  modified_at: string | null
  exists: boolean
}

export async function indexerBatchNoteMeta(paths: string[], expectedVaultId: string): Promise<NoteMetaHit[]> {
  requireNative()
  return invoke<NoteMetaHit[]>('indexer_batch_note_meta', { expectedVaultId, paths })
}

// ── W4: Task commands ────────────────────────────────────────────────────────

/** Mirrors `TaskFilter` in `crates/indexer/src/tasks.rs`. */
export interface TaskQueryFilter {
  status?: string | null
  tag?: string | null
  dueBefore?: string | null
  dueAfter?: string | null
}

/** Mirrors `TaskRow` returned by `query_tasks`. */
export interface TaskRow {
  id: string
  vaultId: string
  /** Canonical note id (`"<vaultId>:<path>"`); never used for navigation. */
  sourceNoteId: string | null
  /** Vault-relative path of the source note, used for navigation and rewrites. */
  sourceNotePath: string | null
  line: number
  title: string
  status: string
  priority: number
  dueAt: string | null
  scheduledAt: string | null
  startAt: string | null
  rrule: string | null
  fieldStyle: 'emoji' | 'dataview'
  tags: string[]
  completedAt: string | null
  createdAt: string
  updatedAt: string
}

/** Mirrors `KanbanBoard` / `KanbanColumn` / `KanbanCard` in `kanban.rs`. */
export interface KanbanCardRow {
  text: string
  status: string
  line: number
  archived: boolean
}

export interface KanbanColumnRow {
  name: string
  cards: KanbanCardRow[]
}

export interface KanbanBoardRow {
  contentHash: string
  sourcePath: string
  columns: KanbanColumnRow[]
}

/**
 * Query tasks from the indexed SQLite store (W4-4).
 * All filter fields are optional; omit to list all tasks.
 */
export async function indexerQueryTasks(
  expectedVaultId: string,
  filter: TaskQueryFilter = {},
  limit = 200,
  offset = 0,
): Promise<TaskRow[]> {
  requireNative()
  return invoke<TaskRow[]>('indexer_query_tasks', {
    expectedVaultId,
    status: filter.status ?? null,
    tag: filter.tag ?? null,
    dueBefore: filter.dueBefore ?? null,
    dueAfter: filter.dueAfter ?? null,
    limit,
    offset,
  })
}

/**
 * Patch a task's status (and optionally due date) in the index and rewrite the
 * source note line.  The Rust handler merges only the provided fields.
 */
export async function indexerUpdateTask(
  expectedVaultId: string,
  taskId: string,
  patch: { status?: string; dueAt?: string | null },
): Promise<void> {
  requireNative()
  return invoke<void>('indexer_update_task', { expectedVaultId, taskId, ...patch, clearDue: patch.dueAt === null })
}

/**
 * Re-index tasks for a single note (called after note saves so the store
 * reflects edits before the next full rebuild).
 */
export async function indexerSyncNoteTasks(expectedVaultId: string, notePath: string): Promise<void> {
  requireNative()
  return invoke<void>('indexer_sync_note_tasks', { expectedVaultId, notePath })
}

/**
 * Parse and return the kanban board for the given vault-relative path.
 * Returns `null` if the file is not a kanban file.
 */
export async function indexerKanbanBoard(expectedVaultId: string, notePath: string): Promise<KanbanBoardRow | null> {
  requireNative()
  return invoke<KanbanBoardRow | null>('indexer_kanban_board', { expectedVaultId, notePath })
}

/**
 * Relocate a kanban card under a different `##` heading in its source file.
 *
 * `line` is the 0-based line number from `KanbanCardRow.line`.
 * `toColumn` is the destination kanban heading.
 * `newStatus` is a single character matching the obsidian-tasks status
 * convention (e.g. `' '` = todo, `'x'` = done, `'-'` = cancelled, `'>'` = deferred).
 *
 * The Rust handler goes through the vault write path, so file-watchers and
 * history entries fire normally.
 */
export async function indexerKanbanMoveCard(
  expectedVaultId: string,
  expectedContentHash: string,
  notePath: string,
  line: number,
  toColumn: string,
  newStatus: string,
): Promise<void> {
  requireNative()
  return invoke<void>('indexer_kanban_move_card', { expectedVaultId, expectedContentHash, notePath, line, toColumn, newStatus })
}
