import type { CollaborativeEditorBinding, CollaborativeEditorSurface, LiveSelection } from '@scriptor/editor/collaboration-port'
import type { LiveNoteSaveLease } from '../hooks/useWorkspaceEditor'
import {
  attachNativeCanonicalProjection, collaborationLiveConnect, collaborationLivePublicKey,
  collaborationLiveStart, collaborationLiveStop, listenToNativeCollaborationRelay,
  nativeLiveCollaborationJournalPort, shareLiveSelection,
  type AuthenticatedNativeRelayEvent, type NativeCollaborationDocument, type NativeCollaborationLease,
} from '../bridge/commands/liveCollaboration'
import { MAX_LIVE_DOCUMENT_BYTES } from './liveCollaborationProtocol'
import { CollaborativeMarkdown, MAX_INITIAL_CHUNK_BYTES } from './liveCollaborationYjs'
import { DurableCollaborationSession } from './liveCollaborationDurableSession'
import { singleTextEdit } from './liveCollaborationEditorBinding'
import type { RecoverableCanonicalProjection } from './liveCollaborationProjection'

const colors = ['#136e61', '#a43c28', '#5551af', '#27649d', '#96386c']
export function peerColor(id: string) {
  let hash = 0
  for (const letter of id) hash = (hash * 31 + letter.charCodeAt(0)) >>> 0
  return colors[hash % colors.length]
}

export interface RoomView {
  status: string
  role?: 'editor' | 'viewer' | 'owner'
  error?: string
  ready?: boolean
  reviewing?: boolean
  people: string[]
  events: { at: number; peer: string; action: string }[]
}

export class LiveWritingRoom {
  readonly scope: NativeCollaborationDocument
  readonly owner: LiveNoteSaveLease
  readonly model: CollaborativeMarkdown
  private readonly update: (view: RoomView) => void
  private view: RoomView = { status: 'Opening the local journal…', people: [], events: [] }
  private lease?: NativeCollaborationLease
  private session?: DurableCollaborationSession
  private projection?: RecoverableCanonicalProjection
  private surface?: CollaborativeEditorSurface
  private unsubscribe?: () => void
  private timer?: ReturnType<typeof setInterval>
  private readonly peers = new Map<string, { payload: string; at: number }>()
  private lastPosition = ''
  private sentAt = 0
  private history: { bytes: Uint8Array; peerId: string; sequence: number }[] = []
  private bytes = 0
  private journalTarget?: string
  private writing?: Promise<void>
  private closing = false
  private failed = false
  private readonly awaiting = new Set<string>()
  private readonly acknowledged = new Set<string>()
  private renderedCursors = ''
  private leaving?: Promise<void>

  constructor(scope: NativeCollaborationDocument, owner: LiveNoteSaveLease, update: (view: RoomView) => void) {
    this.scope = scope
    this.owner = owner
    this.model = new CollaborativeMarkdown(scope)
    this.update = update
  }

  private change(patch: Partial<RoomView>) {
    this.view = { ...this.view, ...patch }
    this.update(this.view)
  }

  private event(peer: string, action: string) {
    const at = Date.now()
    const previous = this.view.events[0]
    const repeat = previous?.peer === peer && previous.action === action && at - previous.at < 1200
    this.change({ events: [{ at, peer, action }, ...this.view.events.slice(repeat ? 1 : 0, 29)].slice(0, 30) })
  }

  private fail = (error: unknown) => {
    if (this.closing) return
    this.failed = true
    this.surface?.setReadOnly(true)
    this.change({ status: 'Live writing paused', error: String(error) })
  }

  async start() {
    this.lease = await collaborationLiveStart(this.scope)
    this.owner.markNativeStarted()
    if (this.lease.baselineHash !== this.owner.baselineHash && !this.lease.fileDiverged)
      throw new Error('The file changed before the room opened.')
    return collaborationLivePublicKey(this.scope.vaultId, this.lease.sessionId)
  }

  async connect(endpoint: string) {
    const id = this.lease!.sessionId
    this.change({ status: 'Checking room membership and loading edits…', error: undefined })
    this.unsubscribe = await listenToNativeCollaborationRelay(this.scope, id, this.receive, this.fail)
    try { await collaborationLiveConnect(this.scope, id, endpoint) }
    catch (error) { this.unsubscribe(); throw error }
  }

  private receive = async (message: AuthenticatedNativeRelayEvent, bytes?: Uint8Array) => {
    if (message.kind === 'ack') {
      if (!this.awaiting.delete(message.messageId!)) this.acknowledged.add(message.messageId!)
      return
    }
    if (this.closing || this.failed) return
    const peer = message.peerId!
    if (message.kind === 'membership') {
      this.change({ role: message.role })
      this.surface?.setReadOnly(message.role === 'viewer')
      return
    }
    if (message.kind === 'caught_up') {
      this.model.hydrateHistory(this.history)
      this.history = []
      this.session = new DurableCollaborationSession(this.scope, this.lease!.sessionId,
        nativeLiveCollaborationJournalPort(), this.model)
      await this.session.restore()
      if (this.closing || this.failed) return
      if (message.role !== 'viewer') for (const row of this.session.pendingForRelay()) this.awaiting.add(row.messageId)
      this.change({ role: message.role })
      if (this.session.value !== this.owner.markdown) {
        this.change({ reviewing: true, status: 'Review the room copy before replacing the saved note.' })
      } else this.accept()
      return
    }
    if (message.kind === 'awareness') {
      if (peer === this.scope.peerId || (!this.peers.has(peer) && this.peers.size >= 50)) return
      if (!this.peers.has(peer)) {
        this.event(peer, 'is present')
        this.sentAt = 0
      }
      this.peers.set(peer, { payload: message.payload!, at: performance.now() })
      return
    }
    if (!bytes) return
    if (!this.session) {
      this.bytes += bytes.length
      if (this.bytes > 64 * 1024 * 1024 || this.history.length >= 100000) throw new Error('Room history exceeds the replay budget.')
      this.history.push({ bytes, sequence: message.clientSeq!, peerId: peer })
      return
    }
    // Never apply an incoming splice over an optimistic local draft.
    while (this.writing) await this.writing
    if (this.closing || this.failed) return
    const before = this.session.value
    this.session.receiveRemote(bytes, { ...this.scope, peerId: peer })
    const edit = singleTextEdit(before, this.session.value)
    if (edit) {
      this.surface?.applyRemoteEdit(edit)
      const line = before.slice(0, edit.from).split('\n').length
      const verb = edit.from === edit.to ? 'typed' : edit.insert ? 'replaced text' : 'deleted text'
      this.event(peer, verb + ' on line ' + line)
    }
  }

  accept() {
    if (!this.session || this.projection || this.failed || this.closing) return
    this.projection = attachNativeCanonicalProjection(this.scope, this.lease!, this.owner, this.session, this.fail)
    this.timer = setInterval(() => this.presence(), 100)
    this.change({ ready: true, reviewing: false, status: 'Connected' })
  }

  private presence() {
    if (!this.surface || this.closing || this.failed || this.writing) return
    const now = performance.now()
    const selections: LiveSelection[] = []
    for (const [peer, data] of this.peers) {
      if (now - data.at > 12000) {
        this.peers.delete(peer)
        this.event(peer, 'is no longer visible')
        continue
      }
      const range = this.model.resolveSelection(data.payload)
      if (range) selections.push({ ...range, peer, color: peerColor(peer) })
    }
    const people = [...this.peers.keys()]
    if (people.join(',') !== this.view.people.join(',')) this.change({ people })
    const rendered = JSON.stringify(selections)
    if (this.renderedCursors !== rendered) {
      this.renderedCursors = rendered
      this.surface.showSelections?.(selections)
    }
    const pos = this.surface.selection?.()
    if (!pos || document.hidden) return
    const payload = this.model.encodeSelection(pos.anchor, pos.head)
    if (payload === this.lastPosition && this.sentAt && now - this.sentAt < 3000) return
    this.lastPosition = payload
    this.sentAt = now
    void shareLiveSelection(this.scope, this.lease!.sessionId, payload).catch(this.fail)
  }

  private async drain(surface: CollaborativeEditorSurface) {
    const session = this.session!
    while (true) {
      const target = surface.getValue()
      const edit = singleTextEdit(session.value, target)
      if (!edit) break
      this.journalTarget = target
      try {
        const sent = await session.edit(edit.from, edit.to, edit.insert)
        if (sent && !this.acknowledged.delete(sent.messageId)) this.awaiting.add(sent.messageId)
      } finally { this.journalTarget = undefined }
    }
  }

  readonly binding: CollaborativeEditorBinding = {
    onError: this.fail,
    connect: surface => {
      const release = this.session!.claimEditorOwner()
      this.surface = surface
      surface.setReadOnly(this.failed || this.view.role === 'viewer')
      return {
        acceptsDraft: markdown => {
          // While a write is in flight, the next splice starts at its target.
          const edit = singleTextEdit(this.journalTarget ?? this.value, markdown)
          const encoder = new TextEncoder()
          const error = encoder.encode(markdown).length > MAX_LIVE_DOCUMENT_BYTES
            ? 'Change skipped. Live notes can contain up to 2 MiB.'
            : edit && encoder.encode(edit.insert).length > MAX_INITIAL_CHUNK_BYTES
              ? 'Change skipped. Paste smaller sections of up to 120 KiB each.'
              : undefined
          if (error || this.view.error) queueMicrotask(() => {
            if (!this.closing && !this.failed) this.change({ error })
          })
          return !error
        },
        localChange: () => {
          if (this.failed || this.closing || this.view.role === 'viewer') return Promise.reject(new Error('Editing is paused.'))
          this.writing ??= this.drain(surface).finally(() => { this.writing = undefined })
          return this.writing
        },
        dispose: () => { release(); this.surface = undefined },
      }
    },
  }

  get value() { return this.session?.value ?? '' }

  close() {
    this.leaving ??= this.finish().catch(error => { this.leaving = undefined; throw error })
    return this.leaving
  }

  private async finish() {
    this.closing = true
    clearInterval(this.timer)
    this.surface?.setReadOnly(true)
    if (!this.lease) await this.owner.abortBeforeNativeStart()
    else {
      await this.writing
      if (this.session?.retryPending) {
        const retry = await this.session.retry()
        if (!this.acknowledged.delete(retry.messageId)) this.awaiting.add(retry.messageId)
      }
      if (this.surface && this.session && this.surface.getValue() !== this.session.value) await this.drain(this.surface)
      const deadline = performance.now() + 5000
      while (!this.failed && this.awaiting.size && this.unsubscribe && performance.now() < deadline)
        await new Promise(resolve => setTimeout(resolve, 50))
      if (this.awaiting.size && this.unsubscribe) {
        this.unsubscribe()
        this.unsubscribe = undefined
        throw new Error('Relay delivery is unconfirmed. Leave again to keep edits locally and replay them on your next connection.')
      }
      this.unsubscribe?.()
      if (this.projection?.blocked) await this.projection.retry()
      await this.projection?.waitUntilProjected()
      await this.owner.releaseAfterNativeStop(async () => {
        if (this.session) await this.session.close()
        else await collaborationLiveStop(this.scope.vaultId, this.lease!.sessionId)
      })
      this.projection?.dispose()
    }
    this.model.close()
  }
}
