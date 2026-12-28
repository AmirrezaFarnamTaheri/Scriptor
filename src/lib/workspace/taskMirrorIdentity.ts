/** A pure preflight; the native provider broker still owns authorization. */
export interface TaskIdentityNote {
  readonly path: string
  readonly tasks: readonly { readonly text: string }[]
}

/**
 * Same-title tasks are assigned stable IDs by occurrence order in the Rust
 * indexer. Reordering them makes ownership ambiguous even when the IDs remain
 * distinct, so do not submit Google Tasks mutations before explicit review.
 */
export function assertUnambiguousTaskTitles(notes: readonly TaskIdentityNote[]): void {
  const titlesByPath = new Map<string, Set<string>>()
  for (const note of notes) {
    if (typeof note.path !== 'string' || !note.path.trim() || !Array.isArray(note.tasks)) {
      throw new Error('Invalid local task source. Review the note before syncing Google Tasks.')
    }
    let titles = titlesByPath.get(note.path)
    if (!titles) {
      titles = new Set<string>()
      titlesByPath.set(note.path, titles)
    }
    for (const task of note.tasks) {
      if (typeof task.text !== 'string') {
        throw new Error('Invalid local task title. Review the note before syncing Google Tasks.')
      }
      // Match the indexer's whitespace-collapse identity, without folding case.
      const identity = task.text.trim().replace(/\s+/gu, ' ')
      if (titles.has(identity)) {
        throw new Error('Indistinguishable duplicate task titles in one note. Give these tasks distinct titles and review their Google Tasks ownership before syncing.')
      }
      titles.add(identity)
    }
  }
}

const SOURCE_MARKER_PREFIX = 'Scriptor source:'
const legacyPrefix = SOURCE_MARKER_PREFIX + ' '
const anyVaultPrefix = legacyPrefix + 'vault:'

function markerLines(notes: string | null): string[] {
  return (notes ?? '').split(/\r\n?|\n/)
}

/** Builds the stable source marker used to deduplicate mirrored vault tasks. */
function vaultSourcePrefix(vaultId: string): string {
  return `${anyVaultPrefix}${encodeURIComponent(vaultId)}:`
}

export function sourceMarker(vaultId: string, taskId: string): string {
  return `${vaultSourcePrefix(vaultId)}${taskId}`
}

/** A source-bound subset of local/provider task metadata, without credentials. */
export interface SourceOwnedLocalNote {
  readonly tasks: readonly { readonly id: string; readonly text: string }[]
}
export interface SourceOwnedRemoteTask {
  readonly title: string
  readonly notes: string | null
}

/**
 * An exact provider marker identifies a source task, but a note move/rename
 * can change its generated ID. If an orphaned owned provider record shares a
 * title with a currently unbound local task, silently completing the former
 * while creating the latter could mutate the same task twice. Ask for review.
 */
export function assertNoAmbiguousTaskRebindings(
  vaultId: string,
  notes: readonly SourceOwnedLocalNote[],
  remotes: readonly SourceOwnedRemoteTask[],
): void {
  const localTasks = notes.flatMap(note => note.tasks)
  const localIds = new Set(localTasks.map(task => task.id))
  const matchedIds = new Set<string>()
  const staleOwnedTitles = new Set<string>()
  const scopedPrefix = vaultSourcePrefix(vaultId)
  // A stale source marker is review-only evidence, not a key lookup. Case or
  // Unicode-normalization changes after a move must not silently create and
  // complete different provider tasks for the same human-readable title.
  const normalize = (text: string) => text.trim().replace(/\s+/gu, ' ').toLowerCase().normalize('NFC')
  for (const remote of remotes) {
    let staleOwned = false
    for (const marker of markerLines(remote.notes)) {
      if (marker.startsWith(scopedPrefix)) {
        const id = marker.slice(scopedPrefix.length)
        if (localIds.has(id)) matchedIds.add(id)
        else staleOwned = true
      } else if (marker.startsWith(legacyPrefix) && !marker.startsWith(anyVaultPrefix)) {
        const id = marker.slice(legacyPrefix.length)
        if (localIds.has(id)) matchedIds.add(id)
        // Pre-vault markers are unscoped. An orphan may belong to this
        // vault's moved task OR another vault, and its title cannot settle
        // that ambiguity. Require review before any new provider write.
        else staleOwned = true
      }
    }
    // A provider edit can erase the source marker. A title alone neither
    // establishes ownership nor proves a second create is safe.
    if (staleOwned || !markerLines(remote.notes).some(line => line.startsWith(legacyPrefix))) {
      staleOwnedTitles.add(normalize(remote.title))
    }
  }
  for (const task of localTasks) {
    if (!matchedIds.has(task.id) && staleOwnedTitles.has(normalize(task.text))) {
      throw new Error('Ambiguous moved or renamed task ownership. Review the matching Google Task or give the local task a distinct title.')
    }
  }
}

export function reconciledTaskNotes(remoteNotes: string | null, vaultId: string, taskId: string): string {
  const marker = sourceMarker(vaultId, taskId)
  if (!remoteNotes) return marker
  // Upgrade exact unscoped IDs in place. Preserve user text and line endings.
  let seen = false
  return remoteNotes.split(/(\r\n?|\n)/).map(line => {
    if (line !== legacyPrefix + taskId && line !== marker) return line
    if (seen) return ''
    seen = true
    return marker
  }).join('')
}

/** Validate every ownership claim once before constructing provider writes. */
export function indexTaskOwners<T extends SourceOwnedRemoteTask & { id: string }>(
  vaultId: string, localIds: ReadonlySet<string>, tasks: readonly T[],
) {
  const ownedPrefix = vaultSourcePrefix(vaultId)
  const remoteOwners = new Set<string>()
  const legacyOwners = new Set<string>()
  const byTaskId = new Map<string, T>()
  const scopedIds = new Set<string>()
  const remoteIds = new Set<string>()
  for (const remoteTask of tasks) {
    if (!remoteTask.id.trim() || remoteIds.has(remoteTask.id)) {
      throw new Error('Duplicate or missing Google Task identity. Refresh and review the Tasks list before syncing.')
    }
    remoteIds.add(remoteTask.id)

    // The same remote task cannot own two different local tasks. Legacy
    // markers only participate when their exact ID exists in this vault;
    // unscoped markers from other vaults do not authorize a rebind.
    const claimedLocalIds = new Set<string>()
    let hasForeignVaultOwner = false
    const markers = new Set(markerLines(remoteTask.notes))
    for (const marker of markers) {
      if (marker.startsWith(ownedPrefix)) {
        const taskId = marker.slice(ownedPrefix.length)
        if (!taskId || taskId !== taskId.trim()) {
          throw new Error('Invalid Google Tasks ownership marker. Review this record before syncing.')
        }
        claimedLocalIds.add(taskId)
        if (remoteOwners.has(marker)) {
          throw new Error('Duplicate Google Tasks ownership marker. Review duplicate Google Tasks before syncing.')
        }
        remoteOwners.add(marker)
        scopedIds.add(remoteTask.id)
      } else if (marker.startsWith(anyVaultPrefix)) {
        // Never rebind a shared provider record across vaults, even when
        // one of its other ownership claims is an exact legacy task ID.
        hasForeignVaultOwner = true
      } else if (marker.startsWith(legacyPrefix)) {
        const taskId = marker.slice(legacyPrefix.length)
        if (!localIds.has(taskId)) continue
        claimedLocalIds.add(taskId)
        if (legacyOwners.has(marker)) {
          throw new Error('Ambiguous legacy Google Tasks ownership. Review duplicates before syncing.')
        }
        legacyOwners.add(marker)
      }
    }
    if (claimedLocalIds.size > 1) {
      throw new Error('Ambiguous Google Tasks ownership. One Google Task claims multiple vault tasks; review before syncing.')
    }
    if (hasForeignVaultOwner && claimedLocalIds.size > 0) {
      throw new Error('A Google Task is claimed by multiple vaults. Review ownership before syncing.')
    }
    // A legacy and a scoped marker on different provider records still
    // claim the same local identity. Never choose one by list order.
    for (const taskId of claimedLocalIds) {
      if (byTaskId.has(taskId)) {
        throw new Error('Ambiguous Google Tasks ownership. Multiple Google Tasks claim one vault task; review before syncing.')
      }
      byTaskId.set(taskId, remoteTask)
    }
  }
  return { byTaskId, scopedIds }
}
