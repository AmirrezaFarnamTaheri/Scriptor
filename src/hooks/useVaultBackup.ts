import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import {
  indexerRebuild,
  vaultCreateBackup,
  vaultDeleteBackup,
  vaultListBackups,
  vaultRestoreBackup,
} from '../bridge/commands'
import type { VaultBackupEntry, VaultRestoreStatus } from '../bridge/commands'
import { buildRestoreOperationReceipt, visibleOperationReceipt, type OperationReceipt } from '../lib/workspace/operationReceipt'
import { backupDeleteKey, hasUnconfirmedBackupDeleteInDestination, isBackupDeleteHeld, observeBackupDelete } from '../lib/workspace/backupDeleteOutcome'
import type { TypedOperationOutcome } from '../lib/workspace/operationOutcome'
import { classifyVaultRestoreStatus, classifyVaultRestoreFailure, isVaultRestoreQuarantined } from '../lib/restoreOutcome'
import { backupRetentionCandidates, DEFAULT_VAULT_BACKUP_SETTINGS, validateVaultBackupSettings, type VaultBackupSettings } from '../lib/vaultBackupPolicy'
import { readVersionedStorage, writeVersionedStorage } from '../lib/versionedStorage'

const STORAGE_KEY = 'scriptor:vault-backup-settings'
// Reuse one empty snapshot across renders when the current vault has no loaded backups.
const EMPTY_BACKUPS: VaultBackupEntry[] = []

interface VaultLifecycleEventDetail {
  backupName: string
  indexReady?: boolean
  waitUntil: (promise: Promise<unknown>) => void
}

/** Dispatches a restore lifecycle event and waits for registered consumers. */
async function dispatchVaultLifecycleEvent(
  name: string,
  detail: Omit<VaultLifecycleEventDetail, 'waitUntil'>,
): Promise<void> {
  const waits: Promise<unknown>[] = []
  const eventDetail: VaultLifecycleEventDetail = {
    ...detail,
    waitUntil: (promise) => waits.push(Promise.resolve(promise)),
  }
  window.dispatchEvent(new CustomEvent<VaultLifecycleEventDetail>(name, { detail: eventDetail }))
  if (waits.length > 0) await Promise.all(waits)
}

function loadSettings(): VaultBackupSettings {
  return readVersionedStorage({
    key: STORAGE_KEY,
    schemaVersion: 1,
    fallback: DEFAULT_VAULT_BACKUP_SETTINGS,
    validate: validateVaultBackupSettings,
  })
}

function saveSettings(settings: VaultBackupSettings): void {
  writeVersionedStorage(STORAGE_KEY, 1, settings)
}

/** Manages scheduled backups, retention, restore lifecycle events, and status. */
export function useVaultBackup(vaultOpen: boolean, vaultId: string | null) {
  const ownedVaultId = vaultOpen ? vaultId : null
  const [settings, setSettingsState] = useState<VaultBackupSettings>(loadSettings)
  const [backupView, setBackupView] = useState<{vaultId: string | null; path: string; value: VaultBackupEntry[]; error: string | null; loading: boolean}>({vaultId: ownedVaultId, path: settings.backupPath, value: [], error: null, loading: true})
  const [errorView, setErrorView] = useState<{vaultId: string | null; path: string; value: string | null}>({vaultId: ownedVaultId, path: settings.backupPath, value: null})
  const [messageView, setMessageView] = useState<{vaultId: string | null; path: string; value: string | null}>({vaultId: ownedVaultId, path: settings.backupPath, value: null})
  // Observational, renderer-owned receipt; native transaction state stays authoritative.
  const [restoreReceipt, setRestoreReceipt] = useState<OperationReceipt | null>(null)
  const [deleteReceiptView, setDeleteReceiptView] = useState<{
    vaultId: string; backupPath: string; outcome: TypedOperationOutcome
  } | null>(null)
  // An uncertain native delete is not a rollback. Keep its exact backup blocked
  // through same-session vault/path switches until a restart and fresh review.
  const [unconfirmedDeleteKeys, setUnconfirmedDeleteKeys] = useState<ReadonlySet<string>>(() => new Set())
  const unconfirmedDeleteKeysRef = useRef<Set<string>>(new Set())
  const [isBusy, setIsBusy] = useState(false)
  // A lost native restore reply can hide already-promoted files. Keep this
  // affected vaults quarantined for the remainder of this app session, even if
  // several vaults encounter uncertain results. A full restart clears them.
  const [recoveryHoldVaultIds, setRecoveryHoldVaultIds] = useState<ReadonlySet<string>>(() => new Set())
  const recoveryRequired = isVaultRestoreQuarantined(recoveryHoldVaultIds, ownedVaultId)
  // Hide a previous vault's data on the very first render after switching.
  // React forbids synchronous setState in effects; owner-keyed state needs no reset effect.
  // Backups are identified by both vault and destination directory. Never
  // expose stale entries from the previous path to Restore/Delete controls.
  const visibleBackups = backupView.vaultId === ownedVaultId && backupView.path === settings.backupPath ? backupView : null
  const backups = visibleBackups?.value ?? EMPTY_BACKUPS
  const backupListError = visibleBackups?.error ?? null
  const backupListLoading = !visibleBackups || visibleBackups.loading
  const lastError = errorView.vaultId === ownedVaultId && errorView.path === settings.backupPath ? errorView.value : null
  const lastMessage = messageView.vaultId === ownedVaultId && messageView.path === settings.backupPath ? messageView.value : null
  const lastRestoreReceipt = visibleOperationReceipt(restoreReceipt, ownedVaultId, settings.backupPath)
  const lastDeleteOutcome = deleteReceiptView?.vaultId === ownedVaultId
    && deleteReceiptView.backupPath === settings.backupPath ? deleteReceiptView.outcome : null
  const isBackupDeleteUnconfirmed = useCallback((backupName: string) =>
    Boolean(ownedVaultId && isBackupDeleteHeld(unconfirmedDeleteKeys, {
      vaultId: ownedVaultId, backupPath: settings.backupPath, backupName,
    })), [ownedVaultId, settings.backupPath, unconfirmedDeleteKeys])
  const setBackups = useCallback((value: VaultBackupEntry[]) => setBackupView({vaultId: ownedVaultId, path: settings.backupPath, value, error: null, loading: false}), [ownedVaultId, settings.backupPath])
  const setBackupListError = useCallback(() => setBackupView({vaultId: ownedVaultId, path: settings.backupPath, value: [], error: 'Could not load backups from this location. Check its path and access permissions.', loading: false}), [ownedVaultId, settings.backupPath])
  const setLastError = useCallback((value: string | null) => setErrorView({vaultId: ownedVaultId, path: settings.backupPath, value}), [ownedVaultId, settings.backupPath])
  const setLastMessage = useCallback((value: string | null) => setMessageView({vaultId: ownedVaultId, path: settings.backupPath, value}), [ownedVaultId, settings.backupPath])
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const operationBusyRef = useRef(false)
  // Reject older same-vault, same-folder inventory replies, including failures.
  const backupListRequestEpochRef = useRef(0)
  const recoveryHoldRef = useRef<Set<string>>(new Set())
  const quarantineRestore = useCallback((id: string) => {
    recoveryHoldRef.current.add(id)
    setRecoveryHoldVaultIds(new Set(recoveryHoldRef.current))
  }, [])
  const currentVaultRef = useRef<string | null>(ownedVaultId)
  const currentBackupPathRef = useRef(settings.backupPath)

  // Settings can stay mounted across vault switches. Keep their backup names
  // and status messages owned by the vault that produced them.
  useLayoutEffect(() => {
    currentVaultRef.current = ownedVaultId
    currentBackupPathRef.current = settings.backupPath
  }, [ownedVaultId, settings.backupPath])

  const ownsVault = useCallback((id: string) => currentVaultRef.current === id, [])
  const ownsBackupScope = useCallback((id: string, path: string) => currentVaultRef.current === id && currentBackupPathRef.current === path, [])
  // A scheduled backup, manual backup, restore and deletion must not overlap.
  // State alone is not a mutex: two invocations may race before React renders.
  const beginOperation = useCallback(() => {
    if (operationBusyRef.current || isVaultRestoreQuarantined(recoveryHoldRef.current, ownedVaultId)) return false
    // No read started before a native mutation may later publish inventory.
    backupListRequestEpochRef.current += 1
    operationBusyRef.current = true
    setIsBusy(true)
    return true
  }, [ownedVaultId])
  const finishOperation = useCallback(() => {
    operationBusyRef.current = false
    setIsBusy(false)
  }, [])

  const setSettings = useCallback((patch: Partial<VaultBackupSettings>) => {
    setSettingsState((prev) => {
      const next = validateVaultBackupSettings({ ...prev, ...patch })
      saveSettings(next)
      return next
    })
  }, [])

  const listBackups = useCallback(async () => {
    const requestEpoch = ++backupListRequestEpochRef.current
    if (!ownedVaultId) {
      setBackups([])
      return
    }
    const requestedVault = ownedVaultId
    const requestedPath = settings.backupPath
    try {
      const list = await vaultListBackups(requestedPath || undefined)
      if (ownsBackupScope(requestedVault, requestedPath) && requestEpoch === backupListRequestEpochRef.current) {
        setBackups(list || [])
      }
    } catch {
      if (ownsBackupScope(requestedVault, requestedPath) && requestEpoch === backupListRequestEpochRef.current) {
        setBackupListError()
      }
    }
  }, [ownedVaultId, settings.backupPath, ownsBackupScope, setBackups, setBackupListError])

  const triggerBackup = useCallback(async () => {
    if (!ownedVaultId || !beginOperation()) return
    const requestedVault = ownedVaultId
    const requestedPath = settings.backupPath
    setLastError(null)
    setLastMessage(null)
    try {
      const entry = await vaultCreateBackup(requestedPath || undefined)
      if (!ownsBackupScope(requestedVault, requestedPath)) return
      setLastMessage(`Backup created: ${entry.name}`)

      const allBackups = (await vaultListBackups(requestedPath || undefined)) || []
      if (!ownsBackupScope(requestedVault, requestedPath)) return
      const sorted = [...allBackups].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      )
      const deleted = new Set<string>()
      if (hasUnconfirmedBackupDeleteInDestination(unconfirmedDeleteKeysRef.current, {
        vaultId: requestedVault, backupPath: requestedPath,
      })) {
        // Creating a new snapshot remains safe. But an earlier automatic or
        // manual deletion lacks a native reply: never blindly prune this
        // destination until the user restarts and reconciles its inventory.
        backupListRequestEpochRef.current += 1
        setBackups(sorted)
        setLastError('Automatic retention is paused: a previous backup deletion in this vault and destination is unconfirmed. Reopen Scriptor and inspect the backup folder before attempting more cleanup.')
        return
      }
      let uncertainName: string | null = null
      let deniedName: string | null = null
      // Shared external directories may contain backups from other vaults.
      // Never prune a backup merely because its timestamp is older.
      for (const old of backupRetentionCandidates(allBackups, entry.name, settings.maxSnapshots)) {
        if (!ownsBackupScope(requestedVault, requestedPath)) return
        const origin = {
          operationId: crypto.randomUUID(),
          vaultId: requestedVault, backupPath: requestedPath, backupName: old.name,
        }
        const observed = await observeBackupDelete(origin, (markSubmitted) =>
          vaultDeleteBackup(old.name, requestedPath || undefined, markSubmitted))
        if (observed.outcome.commit === 'indeterminate') {
          unconfirmedDeleteKeysRef.current.add(backupDeleteKey(origin))
          setUnconfirmedDeleteKeys(new Set(unconfirmedDeleteKeysRef.current))
          setDeleteReceiptView({ vaultId: requestedVault, backupPath: requestedPath, outcome: observed.outcome })
          uncertainName = old.name
          break
        }
        if (observed.outcome.commit === 'confirmed-none') {
          deniedName = old.name
          break
        }
        if (!ownsBackupScope(requestedVault, requestedPath)) return
        deleted.add(old.name)
      }
      // A vault/path switch can occur during the native deletion or its
      // authorization. Preserve its original retry hold, but never publish
      // old-destination inventory or errors over the newly selected owner.
      if (!ownsBackupScope(requestedVault, requestedPath)) return
      // This native mutation's final inventory supersedes any read that
      // began before the create/retention sequence finished.
      backupListRequestEpochRef.current += 1
      setBackups(sorted.filter((backup) => !deleted.has(backup.name)))
      if (uncertainName) {
        setLastError(`Automatic retention deletion of ${uncertainName} is unconfirmed. Native may have deleted it; remaining cleanup is paused until Scriptor is restarted and this backup destination has been inspected. No native delete was retried.`)
      } else if (deniedName) {
        setLastError(`Automatic retention stopped before deleting ${deniedName}. Permission was not granted, or the native submission was not started. Review the backup destination before continuing.`)
      }
    } catch (caught) {
      if (ownsBackupScope(requestedVault, requestedPath)) {
        // The mutation invalidated the old list read. Reconcile with a fresh
        // read-only request, never another native backup submission.
        setLastError(caught instanceof Error ? caught.message : 'Backup failed')
        await listBackups()
      }
    } finally {
      finishOperation()
    }
  }, [ownedVaultId, settings.backupPath, settings.maxSnapshots, beginOperation, finishOperation, ownsBackupScope, listBackups, setBackups, setLastError, setLastMessage])

  const triggerBackupRef = useRef(triggerBackup)
  useEffect(() => {
    triggerBackupRef.current = triggerBackup
  }, [triggerBackup])

  const restoreBackup = useCallback(
    async (backupName: string, onRestored?: () => void) => {
      if (!ownedVaultId || !beginOperation()) return
      const requestedVault = ownedVaultId
      const requestedPath = settings.backupPath
      const operationId = crypto.randomUUID()
      setLastError(null)
      setLastMessage(null)
      setRestoreReceipt(null)
      let restoreApplied = false
      let lastNativeStatus: VaultRestoreStatus | null = null
      try {
        // Flush acknowledged edits, then freeze editor persistence before the
        // native transaction starts replacing authoritative vault files.
        await dispatchVaultLifecycleEvent('scriptor:vault-restore-starting', { backupName })
        // Lifecycle approval is async; do not start restoring the next vault.
        if (!ownsVault(requestedVault)) return
        const result = await vaultRestoreBackup(backupName, settings.backupPath || undefined)
        // Only an explicitly rolled-back restore is safe to resume editor
        // persistence over. Every other status means vault files were already
        // replaced, so resuming the superseded draft would overwrite them.
        const disposition = classifyVaultRestoreStatus(result.status)
        lastNativeStatus = result.status
        restoreApplied = disposition.filesChanged
        setRestoreReceipt(buildRestoreOperationReceipt({ operationId, vaultId: requestedVault, backupName, backupPath: requestedPath, outcome: { kind: 'native-result', status: result.status } }))
        if (!ownsVault(requestedVault)) return

        if (disposition.resumeOldDraft) {
          // Native replacement never mutated vault files, or promoted nothing
          // and rolled back cleanly. Resume the original editor persistence
          // generation and re-arm any still-dirty in-memory draft.
          try {
            await dispatchVaultLifecycleEvent('scriptor:vault-restore-aborted', { backupName })
          } catch (resumeError) {
            setLastError(`${result.message}; editor persistence could not resume: ${resumeError instanceof Error ? resumeError.message : String(resumeError)}`)
            return
          }
          setLastError(result.message)
          return
        }

        if (!disposition.refreshWorkspace) {
          // `committed-needs-reopen` and `recovery-required` both leave the
          // pre-restore session in place: it never ran rename-transaction
          // recovery on the restored tree. The replacement is authoritative,
          // so persistence must stay frozen, but the restored lifecycle and
          // index rebuild must not run against that session. The native
          // message already tells the user to reopen the vault, which
          // reconciles the journal and reloads everything.
          quarantineRestore(requestedVault)
          setLastError(result.message)
          return
        }

        // Reload authoritative editor/config/snippet state before allowing any
        // persistence to resume. Derived index consumers intentionally wait.
        await dispatchVaultLifecycleEvent('scriptor:vault-files-restored', { backupName })
        if (!ownsVault(requestedVault)) return

        let indexReady = true
        try {
          await indexerRebuild(requestedVault)
          setLastMessage(result.message)
        } catch (indexerErr) {
          indexReady = false
          console.warn('Post-restore indexer rebuild failed:', indexerErr)
          setLastMessage(`${result.message} (Index rebuild failed; search may be outdated until next rebuild)`)
        }

        // Refresh summaries/health/graph-dependent state only after the rebuild
        // attempt has reached a terminal result. Consumers can deliberately
        // remain stale/empty when `indexReady` is false.
        if (!ownsVault(requestedVault)) return
        await dispatchVaultLifecycleEvent('scriptor:vault-restored', { backupName, indexReady })
        if (ownsVault(requestedVault)) onRestored?.()
      } catch (caught) {
        if (!ownsVault(requestedVault)) return
        const message = caught instanceof Error ? caught.message : 'Restore failed'
        const failure = classifyVaultRestoreFailure(caught, restoreApplied)
        if (failure === 'freeze-and-reopen') {
          setRestoreReceipt(buildRestoreOperationReceipt({ operationId, vaultId: requestedVault, backupName, backupPath: requestedPath, outcome: { kind: 'reply-missing' } }))
          // The native transaction may have committed before its reply was lost.
          // Do not resume an old draft or silently retry this restore.
          quarantineRestore(requestedVault)
          setLastError('The restore result could not be confirmed. Vault files may have changed; editing remains paused. Restart Scriptor and reopen this vault before saving or attempting another restore.')
          return
        }
        if (failure === 'safe-to-resume') {
          setRestoreReceipt(buildRestoreOperationReceipt({ operationId, vaultId: requestedVault, backupName, backupPath: requestedPath, outcome: { kind: 'not-submitted' } }))
          // This failure is known to precede native restore submission. Only
          // such a failure, or an authoritative rolled-back result, may resume.
          try {
            await dispatchVaultLifecycleEvent('scriptor:vault-restore-aborted', { backupName })
          } catch (resumeError) {
            setLastError(`${message}; editor persistence could not resume: ${resumeError instanceof Error ? resumeError.message : String(resumeError)}`)
            return
          }
          setLastError(message)
        } else {
          if (lastNativeStatus) setRestoreReceipt(buildRestoreOperationReceipt({ operationId, vaultId: requestedVault, backupName, backupPath: requestedPath, outcome: { kind: 'post-commit-refresh-failed', status: lastNativeStatus } }))
          // The filesystem restore is already authoritative. Never label that
          // durable operation as failed merely because UI/index resynchronizing
          // encountered an error afterward. Do not allow another backup mutation
          // until the committed tree has been reconciled by an app restart.
          quarantineRestore(requestedVault)
          setLastError(`Vault files were restored, but workspace resynchronization failed: ${message}`)
        }
      } finally {
        finishOperation()
      }
    },
    [ownedVaultId, settings.backupPath, beginOperation, finishOperation, ownsVault, setLastError, setLastMessage, quarantineRestore],
  )

  const deleteBackup = useCallback(
    async (backupName: string) => {
      if (!ownedVaultId) return
      const requestedVault = ownedVaultId
      const requestedPath = settings.backupPath
      const origin = { operationId: crypto.randomUUID(), vaultId: requestedVault, backupPath: requestedPath, backupName }
      // React state can lag after a rejected native reply. Use a synchronous
      // owner-scoped hold so repeated taps never silently resubmit the delete.
      if (isBackupDeleteHeld(unconfirmedDeleteKeysRef.current, origin) || !beginOperation()) return
      setLastError(null)
      setDeleteReceiptView(null)
      try {
        const observed = await observeBackupDelete(origin, (markSubmitted) =>
          vaultDeleteBackup(backupName, requestedPath || undefined, markSubmitted))
        setDeleteReceiptView({ vaultId: requestedVault, backupPath: requestedPath, outcome: observed.outcome })
        if (observed.outcome.commit === 'indeterminate') {
          unconfirmedDeleteKeysRef.current.add(backupDeleteKey(origin))
          setUnconfirmedDeleteKeys(new Set(unconfirmedDeleteKeysRef.current))
          if (ownsBackupScope(requestedVault, requestedPath)) {
            setLastError('Backup deletion is unconfirmed: native may have deleted this snapshot before its reply was lost. Reopen Scriptor, inspect the originating backup folder, and review before any new deletion. This request will not be retried.')
          }
          return
        }
        if (observed.outcome.commit === 'confirmed-none') {
          if (ownsBackupScope(requestedVault, requestedPath)) {
            setLastError(observed.error instanceof Error ? observed.error.message : 'Backup deletion was not submitted.')
          }
          return
        }
        if (ownsBackupScope(requestedVault, requestedPath)) await listBackups()
      } catch (caught) {
        if (ownsBackupScope(requestedVault, requestedPath)) {
          setLastError(caught instanceof Error ? caught.message : 'Backup deletion could not be classified.')
        }
      } finally {
        finishOperation()
      }
    },
    [ownedVaultId, settings.backupPath, listBackups, beginOperation, finishOperation, ownsBackupScope, setLastError],
  )

  useEffect(() => {
    if (!ownedVaultId) return
    const requestedVault = ownedVaultId
    const requestedPath = settings.backupPath
    let cancelled = false
    const requestEpoch = ++backupListRequestEpochRef.current
    void vaultListBackups(requestedPath || undefined)
      .then((entries) => {
        if (!cancelled && ownsBackupScope(requestedVault, requestedPath) &&
          requestEpoch === backupListRequestEpochRef.current) setBackups(entries || [])
      })
      .catch(() => {
        if (!cancelled && ownsBackupScope(requestedVault, requestedPath) &&
          requestEpoch === backupListRequestEpochRef.current) setBackupListError()
      })
    return () => {
      cancelled = true
    }
  }, [settings.backupPath, ownedVaultId, ownsBackupScope, setBackups, setBackupListError])

  useEffect(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current)
      intervalRef.current = null
    }

    if (settings.enabled && ownedVaultId && settings.intervalMinutes > 0) {
      intervalRef.current = setInterval(
        () => {
          void triggerBackupRef.current()
        },
        settings.intervalMinutes * 60 * 1000,
      )
    }

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current)
        intervalRef.current = null
      }
    }
  }, [settings.enabled, settings.intervalMinutes, ownedVaultId])

  return useMemo(
    () => ({
      settings,
      setSettings,
      backups,
      backupListError,
      backupListLoading,
      isBusy,
      recoveryRequired,
      lastError,
      lastMessage,
      lastRestoreReceipt,
      lastDeleteOutcome,
      isBackupDeleteUnconfirmed,
      triggerBackup,
      restoreBackup,
      deleteBackup,
      listBackups,
    }),
    [settings, setSettings, backups, backupListError, backupListLoading, isBusy, recoveryRequired, lastError, lastMessage, lastRestoreReceipt, lastDeleteOutcome, isBackupDeleteUnconfirmed, triggerBackup, restoreBackup, deleteBackup, listBackups],
  )
}
