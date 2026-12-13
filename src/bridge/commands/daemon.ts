import { invoke } from '@tauri-apps/api/core'

import type {
  BacklinkHit,
  GraphQueryOutput,
  NoteIndexSummary,
  RebuildSummary,
  SaveNoteOutput,
  SearchHit,
  VaultHealthDiagnostics,
  VaultHealthReport,
} from '../../types/vault'
import { requireNative } from '../native.ts'
import {
  parseBacklinkHits,
  parseExportJobOutput,
  parseGraphQueryOutput,
  parseNoteIndexSummaries,
  parseRebuildSummary,
  parseRenameNoteApplyOutput,
  parseSaveNoteOutput,
  parseSearchHits,
  parseVaultHealthDiagnostics,
  parseVaultHealthReport,
} from '../../types/vaultValidators'
import { authorizeSensitiveOperation } from './authorization.ts'

export interface DaemonEndpoint {
  socket_name: string
  pid: number
}

export interface DaemonPingOutput {
  version: string
}

export async function daemonPing(): Promise<DaemonPingOutput> {
  requireNative()
  return invoke<DaemonPingOutput>('daemon_ping')
}

export async function daemonEndpoint(): Promise<DaemonEndpoint> {
  requireNative()
  return invoke<DaemonEndpoint>('daemon_endpoint')
}

export async function daemonStart(): Promise<DaemonEndpoint> {
  requireNative()
  const authorizationToken = await authorizeSensitiveOperation(
    'daemon_control',
    'background-daemon',
  )
  return invoke<DaemonEndpoint>('daemon_start', { authorizationToken })
}

export async function ensureDaemonReady(): Promise<DaemonEndpoint> {
  try {
    return await daemonPing().then(() => daemonEndpoint())
  } catch {
    return daemonStart()
  }
}

let daemonOpenTail: Promise<void> = Promise.resolve()
let latestOpenTarget = ''
let currentDaemonVault = ''

/** Serializes daemon vault switches and discards targets superseded before dispatch. */
export async function daemonOpenVault(rootPath: string): Promise<void> {
  requireNative()
  latestOpenTarget = rootPath
  const task = daemonOpenTail.then(async () => {
    if (latestOpenTarget !== rootPath) return
    await invoke('daemon_open_vault', { rootPath })
    currentDaemonVault = rootPath
  })
  daemonOpenTail = task.then(
    () => undefined,
    () => undefined,
  )
  return task
}

/** Waits until the daemon has finished switching to the latest requested vault. */
async function ensureVaultBarrier(): Promise<void> {
  if (latestOpenTarget && currentDaemonVault !== latestOpenTarget) {
    await daemonOpenTail
  }
}

/** Returns parsed health diagnostics for the daemon's verified vault session. */
export async function daemonHealthDiagnostics(): Promise<VaultHealthDiagnostics> {
  requireNative()
  await ensureVaultBarrier()
  const payload = await invoke<string>('daemon_health_diagnostics')
  return parseVaultHealthDiagnostics(payload)
}

/** Returns the parsed health report for the daemon's verified vault session. */
export async function daemonHealthReport(): Promise<VaultHealthReport> {
  requireNative()
  await ensureVaultBarrier()
  const payload = await invoke<string>('daemon_health_report')
  return parseVaultHealthReport(payload)
}

/** Rebuilds the daemon index after pending vault switches have settled. */
export async function daemonRebuildIndex(): Promise<RebuildSummary> {
  requireNative()
  await ensureVaultBarrier()
  const payload = await invoke<string>('daemon_rebuild_index')
  return parseRebuildSummary(payload)
}

/** Searches the daemon index in the verified vault session. */
export async function daemonSearch(query: string, limit = 25): Promise<SearchHit[]> {
  requireNative()
  await ensureVaultBarrier()
  const payload = await invoke<string>('daemon_search', { query, limit })
  return parseSearchHits(payload)
}

/** Lists indexed note summaries from the verified daemon vault. */
export async function daemonListNoteSummaries(): Promise<NoteIndexSummary[]> {
  requireNative()
  await ensureVaultBarrier()
  const payload = await invoke<string>('daemon_list_note_summaries')
  return parseNoteIndexSummaries(payload)
}

/** Lists backlinks for a vault-relative note through the verified daemon session. */
export async function daemonBacklinks(path: string): Promise<BacklinkHit[]> {
  requireNative()
  await ensureVaultBarrier()
  const payload = await invoke<string>('daemon_backlinks', { path })
  return parseBacklinkHits(payload)
}

/** Queries the verified daemon vault's graph around an optional focus note. */
export async function daemonGraph(focusPath?: string | null, depth = 1): Promise<GraphQueryOutput> {
  requireNative()
  await ensureVaultBarrier()
  const payload = await invoke<string>('daemon_graph', {
    focusPath: focusPath ?? null,
    depth,
  })
  return parseGraphQueryOutput(payload)
}

/** Returns serialized Git status for the verified daemon vault. */
export async function daemonGitStatusJson(expectedVaultId: string): Promise<string> {
  requireNative()
  if (!expectedVaultId?.trim()) {
    throw new Error('A vault identity is required before reading daemon Git status.')
  }
  await ensureVaultBarrier()
  return invoke<string>('daemon_git_status', { expectedVaultId })
}

/** Saves a note through the verified daemon vault and validates the response. */
export async function daemonSaveNote(
  path: string,
  markdown: string,
  expectedContentHash?: string,
  dryRun?: boolean,
): Promise<SaveNoteOutput> {
  requireNative()
  await ensureVaultBarrier()
  const payload = await invoke<string>('daemon_save_note', {
    path,
    markdown,
    expectedContentHash: expectedContentHash ?? null,
    dryRun: dryRun ?? false,
  })
  return parseSaveNoteOutput(payload)
}

/** Updates one note in the verified daemon vault's index. */
export async function daemonUpdateNoteIndex(path: string): Promise<boolean> {
  requireNative()
  await ensureVaultBarrier()
  return invoke<boolean>('daemon_update_note_index', { path })
}

/** Applies a note rename through the verified daemon vault. */
export async function daemonRenameApply(
  fromPath: string,
  toPath: string,
  updateLinks: boolean,
): Promise<import('../../types/vault').RenameNoteApplyOutput> {
  requireNative()
  await ensureVaultBarrier()
  const payload = await invoke<string>('daemon_rename_apply', {
    fromPath,
    toPath,
    updateLinks,
  })
  return parseRenameNoteApplyOutput(payload)
}

/** Starts a note export through the verified daemon vault. */
export async function daemonExportRunNote(
  notePath: string,
  format: string,
  dryRun = false,
  extraPandocArgs: string[] = [],
  outputSubdirectory?: string,
  expectedVaultId?: string,
): Promise<import('../../types/vault').ExportJobOutput> {
  requireNative()
  await ensureVaultBarrier()
  const payload = await invoke<string>('daemon_export_run_note', {
    notePath,
    format,
    dryRun,
    extraPandocArgs,
    outputSubdirectory: outputSubdirectory ?? null,
    expectedVaultId: expectedVaultId ?? null,
  })
  return parseExportJobOutput(payload)
}

export async function daemonExportRunMarkdown(
  notePath: string,
  sourceMarkdown: string,
  format: string,
  dryRun = false,
  extraPandocArgs: string[] = [],
  outputSubdirectory?: string,
  expectedVaultId?: string,
): Promise<import('../../types/vault').ExportJobOutput> {
  requireNative()
  await ensureVaultBarrier()
  const payload = await invoke<string>('daemon_export_run_markdown', {
    notePath,
    sourceMarkdown,
    format,
    dryRun,
    extraPandocArgs,
    outputSubdirectory: outputSubdirectory ?? null,
    expectedVaultId: expectedVaultId ?? null,
  })
  return parseExportJobOutput(payload)
}

export async function daemonReloadConfig(): Promise<void> {
  requireNative()
  await ensureVaultBarrier()
  await invoke<string>('daemon_reload_config')
}
