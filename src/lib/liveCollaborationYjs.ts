import * as Y from 'yjs'
import {
  MAX_LIVE_SEED_FRAMES,
  MAX_LIVE_DOCUMENT_BYTES,
  MAX_LIVE_UPDATE_BYTES,
  parseLiveCollaborationScope,
  type LiveCollaborationScope,
} from './liveCollaborationProtocol.ts'

export interface PreparedCollaborationChange {
  readonly update: Uint8Array
}

export interface RemoteCollaborationAuthor {
  roomId: string
  documentId: string
  epoch: number
  peerId: string
}

export const MAX_INITIAL_CHUNK_BYTES = 120 * 1024
const encoder = new TextEncoder()
const originForBootstrap = Symbol('trusted-owner-bootstrap')
const originForRemote = Symbol('authenticated-remote-update')
const validPeerId = /^[A-Za-z0-9_-]{1,160}$/

function checkedUpdate(value: unknown): Uint8Array {
  if (!(value instanceof Uint8Array) || value.byteLength === 0
    || value.byteLength > MAX_LIVE_UPDATE_BYTES) {
    throw new Error('Invalid or oversized collaboration CRDT update')
  }
  return value
}

function checkedText(markdown: unknown): asserts markdown is string {
  if (typeof markdown !== 'string' || encoder.encode(markdown).byteLength > MAX_LIVE_DOCUMENT_BYTES) {
    throw new Error('Collaboration document exceeds the 2 MiB limit')
  }
}

/**
 * Pure, transport-independent Yjs text model. Not a network client and not an
 * editor binding: the caller MUST durably append each locally returned update
 * to the native journal before sending it, and MUST hydrate only from the
 * authenticated room's seed/replay. No editor can be enabled prior to hydration.
 */
export class CollaborativeMarkdown {
  private readonly scope: LiveCollaborationScope
  private readonly localOrigin = Symbol('local-author-transaction')
  private doc: Y.Doc | null = null
  private history: Y.Doc | null = null
  private undoManager: Y.UndoManager | null = null
  private disposed = false
  private writerId?: number
  private staged: { view: PreparedCollaborationChange; bytes: Uint8Array } | null = null

  constructor(scope: LiveCollaborationScope) {
    this.scope = parseLiveCollaborationScope(scope)
  }

  private seedFrames = 0
  get seedFrameCount(): number { return this.seedFrames }

  get ready(): boolean {
    return !this.disposed && this.doc !== null
  }

  /** Verify a locally approved model is bound to the same native vault lease. */
  boundScope(): LiveCollaborationScope {
    return { ...this.scope }
  }

  get value(): string {
    return this.activeDoc().getText('markdown').toString()
  }

  private activeDoc(): Y.Doc {
    if (this.disposed) throw new Error('Collaboration text session has been disposed')
    if (!this.doc) throw new Error('Authenticated collaboration seed is not ready')
    return this.doc
  }

  private adopt(doc: Y.Doc): void {
    if (this.disposed) throw new Error('Collaboration text session has been disposed')
    if (this.doc) throw new Error('Collaboration seed already initialized')
    const text = doc.getText('markdown')
    checkedText(text.toString())
    this.doc = doc
    doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === this.undoManager) return
      if (origin === this.localOrigin && (this.undoManager?.undoStack.length ?? 0) >= 256) {
        this.undoManager?.clear()
      }
      if (this.history) Y.applyUpdate(this.history, update, origin)
    })
    this.resetHistory()
  }

  // Undo can reinsert far more text than the original deletion transmitted.
  // Run it on a separate replica so an oversized inverse never changes the
  // active document, even transiently, before validation.
  private resetHistory(): void {
    this.undoManager?.destroy()
    this.history?.destroy()
    this.history = new Y.Doc()
    Y.applyUpdate(this.history, Y.encodeStateAsUpdate(this.activeDoc()), originForRemote)
    this.undoManager = new Y.UndoManager(this.history.getText('markdown'), {
      trackedOrigins: new Set([this.localOrigin]),
      captureTimeout: 0,
    })
  }

  /**
   * The room owner creates one canonical bootstrap. Other authors must hydrate
   * from this exact authenticated state, never seed a second copy of the file.
   * Chunking keeps every update under the 256 KiB relay limit.
   */
  initializeOwner(markdown: string): Uint8Array[] {
    if (this.disposed) throw new Error('Collaboration text session has been disposed')
    if (this.doc) throw new Error('Collaboration seed already initialized')
    checkedText(markdown)
    const candidate = new Y.Doc()
    const text = candidate.getText('markdown')
    const updates: Uint8Array[] = []
    const onUpdate = (update: Uint8Array) => {
      updates.push(checkedUpdate(update))
    }
    candidate.on('update', onUpdate)
    try {
      let chunk = ''
      let byteLength = 0
      const appendChunk = () => {
        if (!chunk) return
        const data = chunk
        candidate.transact(() => text.insert(text.length, data), originForBootstrap)
        chunk = ''
        byteLength = 0
      }
      for (const character of markdown) {
        const size = encoder.encode(character).byteLength
        if (byteLength + size > MAX_INITIAL_CHUNK_BYTES) appendChunk()
        chunk += character
        byteLength += size
      }
      appendChunk()
      if (!updates.length) updates.push(checkedUpdate(Y.encodeStateAsUpdate(candidate)))
      if (updates.length > MAX_LIVE_SEED_FRAMES) throw new Error('Too many collaboration bootstrap frames')
      this.adopt(candidate)
      this.seedFrames = updates.length
      return updates
    } catch (error) {
      candidate.destroy()
      throw error
    } finally {
      candidate.off('update', onUpdate)
    }
  }

  /** Reserve only this peer's sequence space across the full authenticated replay. */
  hydrateHistory(history: { bytes: Uint8Array; peerId: string; sequence: number }[]): void {
    if (!history.length || this.doc || this.disposed) throw new Error('Invalid room history')
    const candidate = new Y.Doc()
    let sequence = 0
    try {
      for (const row of history) {
        Y.applyUpdate(candidate, checkedUpdate(row.bytes), originForRemote)
        if (row.peerId === this.scope.peerId) sequence = Math.max(sequence, row.sequence)
      }
      if (candidate.store.pendingStructs || candidate.store.pendingDs) throw new Error('Incomplete collaboration history')
      this.adopt(candidate)
      this.seedFrames = sequence
    } catch (error) {
      candidate.destroy()
      throw error
    }
  }

  /** Seeds a joining client atomically from a trusted room history page set. */
  hydrate(updates: Uint8Array[]): void {
    if (this.disposed) throw new Error('Collaboration text session has been disposed')
    if (this.doc) throw new Error('Collaboration seed already initialized')
    if (!Array.isArray(updates) || updates.length === 0 || updates.length > MAX_LIVE_SEED_FRAMES) {
      throw new Error('Invalid authenticated collaboration bootstrap')
    }
    const candidate = new Y.Doc()
    try {
      for (const update of updates) Y.applyUpdate(candidate, checkedUpdate(update), originForRemote)
      this.adopt(candidate)
      this.seedFrames = updates.length
    } catch (error) {
      candidate.destroy()
      throw error
    }
  }

  private capture(action: () => void, doc = this.activeDoc()): Uint8Array {
    const updates: Uint8Array[] = []
    const observer = (update: Uint8Array, origin: unknown) => {
      if (origin === this.localOrigin || origin === this.undoManager) updates.push(update)
    }
    doc.on('update', observer)
    try {
      action()
    } finally {
      doc.off('update', observer)
    }
    if (!updates.length) return new Uint8Array()
    return checkedUpdate(updates.length === 1 ? updates[0] : Y.mergeUpdates(updates))
  }

  /**
   * Produce a Yjs update against a temporary copy. The active editor text is
   * untouched until the native FULL/WAL append confirms local durability.
   * Only one stage is permitted; an ambiguous append must retry these bytes.
   */
  prepareChange(from: number, to: number, insert: string): PreparedCollaborationChange | null {
    const doc = this.activeDoc()
    if (this.staged) throw new Error('A collaboration update is pending durable retry')
    const text = doc.getText('markdown')
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) ||
      from < 0 || from > to || to > text.length) {
      throw new Error('Invalid CRDT edit range')
    }
    if (typeof insert !== 'string' || encoder.encode(insert).byteLength > MAX_INITIAL_CHUNK_BYTES) {
      throw new Error('CRDT edit insertion exceeds the bounded transaction')
    }
    const before = text.toString()
    const after = before.slice(0, from) + insert + before.slice(to)
    checkedText(after)
    if (after === before) return null

    const replica = new Y.Doc()
    try {
      Y.applyUpdate(replica, Y.encodeStateAsUpdate(doc), originForRemote)
      // A stable staging writer avoids a new CRDT client per keystroke. Send
      // only this transaction, never the entire historical deletion set.
      this.writerId ??= replica.clientID
      replica.clientID = this.writerId
      const candidate = replica.getText('markdown')
      const changes: Uint8Array[] = []
      replica.on('update', (change: Uint8Array) => changes.push(change))
      replica.transact(() => {
        if (to > from) candidate.delete(from, to - from)
        if (insert) candidate.insert(from, insert)
      }, this.localOrigin)
      checkedText(candidate.toString())
      const update = checkedUpdate(changes.length === 1 ? changes[0] : Y.mergeUpdates(changes))
      const view: PreparedCollaborationChange = Object.freeze({ update: new Uint8Array(update) })
      this.staged = { view, bytes: new Uint8Array(update) }
      return view
    } finally {
      replica.destroy()
    }
  }

  /** Apply only the exact update previously acknowledged by the native journal. */
  commitPrepared(prepared: PreparedCollaborationChange): void {
    const doc = this.activeDoc()
    const stage = this.staged
    if (!stage || stage.view !== prepared || !prepared.update ||
      prepared.update.byteLength !== stage.bytes.byteLength ||
      prepared.update.some((byte, index) => byte !== stage.bytes[index])) {
      throw new Error('Prepared collaboration update identity or payload mismatch')
    }
    // Remote edits may have arrived during the native commit. Check the merged
    // materialized size before applying the locally accepted staged update.
    const probe = new Y.Doc()
    try {
      Y.applyUpdate(probe, Y.encodeStateAsUpdate(doc), originForRemote)
      Y.applyUpdate(probe, stage.bytes, originForRemote)
      checkedText(probe.getText('markdown').toString())
    } finally {
      probe.destroy()
    }
    Y.applyUpdate(doc, stage.bytes, this.localOrigin)
    this.staged = null
  }

  /** UTF-16 offsets match CodeMirror and Monaco model positions. */
  change(from: number, to: number, insert: string): Uint8Array {
    const doc = this.activeDoc()
    if (this.staged) throw new Error('A collaboration update is pending durable retry')
    const text = doc.getText('markdown')
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to)
      || from < 0 || from > to || to > text.length) throw new Error('Invalid CRDT edit range')
    if (typeof insert !== 'string' || encoder.encode(insert).byteLength > MAX_INITIAL_CHUNK_BYTES) {
      throw new Error('CRDT edit insertion exceeds one bounded transaction')
    }
    const prior = text.toString()
    checkedText(prior.slice(0, from) + insert + prior.slice(to))
    return this.capture(() => {
      doc.transact(() => {
        if (to > from) text.delete(from, to - from)
        if (insert) text.insert(from, insert)
      }, this.localOrigin)
    })
  }

  /** Accept updates only from a previously authenticated room session. */
  applyRemote(update: Uint8Array, author: RemoteCollaborationAuthor): void {
    const doc = this.activeDoc()
    if (!author || author.roomId !== this.scope.roomId ||
      author.documentId !== this.scope.documentId || author.epoch !== this.scope.epoch ||
      typeof author.peerId !== 'string' || !validPeerId.test(author.peerId)) {
      throw new Error('Collaboration scope mismatch: wrong remote room, document or epoch')
    }
    checkedUpdate(update)
    // Validate and check materialized size in an isolated copy so an invalid
    // remote payload cannot partially mutate an acknowledged local document.
    const probe = new Y.Doc()
    try {
      Y.applyUpdate(probe, Y.encodeStateAsUpdate(doc), originForRemote)
      Y.applyUpdate(probe, update, originForRemote)
      checkedText(probe.getText('markdown').toString())
      if (this.staged) {
        Y.applyUpdate(probe, this.staged.bytes, originForRemote)
        checkedText(probe.getText('markdown').toString())
      }
    } finally {
      probe.destroy()
    }
    Y.applyUpdate(doc, update, originForRemote)
  }

  encodeSelection(anchor: number, head: number): string {
    const text = this.activeDoc().getText('markdown')
    const parts = [anchor, head].map(index => {
      if (!Number.isSafeInteger(index) || index < 0 || index > text.length) throw new Error('Invalid selection')
      return Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(text, index))
    })
    return btoa(String.fromCharCode(parts[0].length, ...parts[0], ...parts[1]))
  }

  resolveSelection(payload: string): { anchor: number; head: number } | null {
    if (typeof payload !== 'string' || payload.length > 256) return null
    try {
      const bytes = Uint8Array.from(atob(payload), c => c.charCodeAt(0))
      const split = 1 + bytes[0]
      if (split < 2 || split >= bytes.length) return null
      const doc = this.activeDoc()
      const [anchor, head] = [bytes.slice(1, split), bytes.slice(split)].map(part => {
        const relative = Y.decodeRelativePosition(part)
        if (relative.tname !== null && relative.tname !== 'markdown') return null
        const pos = Y.createAbsolutePositionFromRelativePosition(relative, doc)
        return pos?.type === doc.getText('markdown') ? pos.index : null
      })
      return anchor === null || head === null ? null : { anchor, head }
    } catch { return null }
  }

  stateVector(): Uint8Array {
    return Y.encodeStateVector(this.activeDoc())
  }

  /** Returns a bounded update; large catch-up must use cursor-paged replay. */
  diff(otherStateVector: Uint8Array): Uint8Array {
    if (!(otherStateVector instanceof Uint8Array)
      || otherStateVector.byteLength > MAX_LIVE_UPDATE_BYTES) {
      throw new Error('Invalid collaboration state vector')
    }
    return checkedUpdate(Y.encodeStateAsUpdate(this.activeDoc(), otherStateVector))
  }

  private applyHistory(action: 'undo' | 'redo'): Uint8Array | null {
    if (this.staged) throw new Error('A collaboration update is pending durable retry')
    const doc = this.activeDoc()
    const manager = this.undoManager
    const history = this.history
    if (!manager || !history) throw new Error('Local undo manager is not initialized')
    try {
      const update = this.capture(() => { manager[action]() }, history)
      if (!update.byteLength) return null
      checkedText(history.getText('markdown').toString())
      Y.applyUpdate(doc, update, manager)
      return update
    } catch (error) {
      this.resetHistory()
      throw error
    }
  }

  undo(): Uint8Array | null { return this.applyHistory('undo') }
  redo(): Uint8Array | null { return this.applyHistory('redo') }

  close(): void {
    if (this.disposed) return
    this.disposed = true
    this.staged = null
    this.undoManager?.destroy()
    this.history?.destroy()
    this.history = null
    this.doc?.destroy()
    this.undoManager = null
    this.doc = null
  }
}
