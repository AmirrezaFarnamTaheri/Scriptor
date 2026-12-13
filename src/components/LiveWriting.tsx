import { useEffect, useRef, useState } from 'react'
import { MarkdownEditor } from '@scriptor/editor/codemirror'
import type { LiveNoteSaveLease } from '../hooks/useWorkspaceEditor'
import { LiveWritingRoom, peerColor, type RoomView } from '../lib/liveWritingRoom'
import { parseLiveCollaborationScope } from '../lib/liveCollaborationProtocol'
import { writeClipboardText } from '../lib/clipboardText'
import '../styles/components/live-writing.css'

export type ClaimNote = () => Promise<LiveNoteSaveLease>
export default function LiveWriting({ claim, dismiss }: { claim: ClaimNote; dismiss(): void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const active = useRef<LiveWritingRoom | null>(null)
  const [room, setRoom] = useState<LiveWritingRoom>()
  const [view, setView] = useState<RoomView>()
  const [busy, setBusy] = useState(false)
  const [key, setKey] = useState('')
  const [copyStatus, setCopyStatus] = useState('')
  const [error, setError] = useState('')
  const [endpoint, setEndpoint] = useState('')
  const [joining, setJoining] = useState(false)
  useEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => {
      modal.close()
      void active.current?.close().catch(reason => console.error('Live note remains locked', reason))
    }
  }, [])

  async function open(form: FormData) {
    setBusy(true)
    setError('')
    try {
      const ids = { roomId: String(form.get('room')).trim(), documentId: String(form.get('document')).trim(),
        epoch: Number(form.get('epoch')), peerId: String(form.get('peer')).trim() }
      parseLiveCollaborationScope({ ...ids, vaultId: 'local' })
      const owner = await claim()
      const next = new LiveWritingRoom({ ...ids, vaultId: owner.vaultId, notePath: owner.path }, owner, setView)
      setRoom(next)
      let pem: string
      try { pem = await next.start() }
      catch (reason) {
        if (dialog.current) active.current = next
        else await next.close()
        throw reason
      }
      if (!dialog.current) { await next.close(); return }
      active.current = next
      setKey(pem)
    } catch (reason) { setError(String(reason)) }
    finally { setBusy(false) }
  }

  async function join() {
    setBusy(true)
    setError('')
    setJoining(true)
    try { await room!.connect(endpoint.trim()) }
    catch (reason) { setError(String(reason)); setJoining(false) }
    finally { setBusy(false) }
  }

  async function leave() {
    setBusy(true)
    try {
      await room?.close()
      active.current = null
      dismiss()
    } catch (reason) { setError('Could not finish saving. Copy any unsaved text before retrying. ' + String(reason)) }
    finally { setBusy(false) }
  }

  return <dialog ref={dialog} className="live-writing" aria-modal="true" aria-labelledby="live-heading" onCancel={e => {
    e.preventDefault()
    if (!busy && !joining) void leave()
  }}>
    <header><h2 id="live-heading">Write together</h2>
      <button type="button" disabled={busy} onClick={() => void leave()}>{view?.ready ? 'Save and leave' : 'Close'}</button>
    </header>
    {error && <p role="alert">{error}</p>}
    {view?.error && <p role="alert">{view.error}</p>}
    {!room && <form onSubmit={e => { e.preventDefault(); void open(new FormData(e.currentTarget)) }}>
      <p>Use your Scriptor room invitation. Live writing shares this note, selections and activity with the relay and room members. Google and Overleaf use separate saved changes.</p>
      <label>Room ID<input name="room" required maxLength={160} /></label>
      <label>Document ID<input name="document" required maxLength={160} /></label>
      <label>Your writer ID<input name="peer" required maxLength={160} /></label>
      <label>Room epoch<input type="number" name="epoch" defaultValue={1} required min={1} /></label>
      <button disabled={busy}>Prepare saved note</button>
    </form>}
    {key && !joining && <form onSubmit={e => { e.preventDefault(); void join() }}>
      <p>{room?.owner.path} · {room?.scope.peerId}</p>
      <details><summary>Register this device</summary>
        <p>Give this public key to the room operator before joining for the first time.</p>
        <textarea aria-label="Public registration key" readOnly value={key} onFocus={event => event.target.select()} />
        <button type="button" onClick={() => {
          void writeClipboardText(key).then(() => setCopyStatus('Public key copied.'),
            () => setCopyStatus('Select the public key above and copy it manually.'))
        }}>Copy public key</button>
        {copyStatus && <p role="status">{copyStatus}</p>}
      </details>
      <label>Trusted relay address<input type="url" placeholder="wss://relay.example.org/v1/live" value={endpoint} required onChange={e => setEndpoint(e.target.value)} /></label>
      <button disabled={busy}>Join live room</button>
    </form>}
    {joining && <p role="status">{view?.status ?? 'Connecting…'} {view?.role && ' · ' + view.role} {view?.ready && ' · ' + room?.scope.peerId}</p>}
    {room && view?.reviewing && <>
      <h3>Room copy</h3><pre>{room.value}</pre>
      <details><summary>Current saved note</summary><pre>{room.owner.markdown}</pre></details>
      <button disabled={busy || !!view.error} onClick={() => { try { room.accept() } catch (reason) { setError(String(reason)) } }}>Use room copy for this note</button>
    </>}
    {room && view?.ready && <>
      <div className="live-people" aria-label="Other writers">{view.people.map(peer =>
        <bdi key={peer} style={{ borderColor: peerColor(peer) }}>{peer}</bdi>)}</div>
      <MarkdownEditor className="live-editor" value={room.value} collaboration={room.binding} readOnly onChange={() => {}} />
      <details><summary>Recent activity ({view.events.length})</summary>
        <p>Times show when this device received each change.</p>
        <ol>{view.events.map(({ at, peer, action }, index) => <li key={at + ':' + index}>
          <time dateTime={new Date(at).toISOString()}>{new Date(at).toLocaleTimeString()}</time> <bdi>{peer}</bdi> {action}
        </li>)}</ol>
      </details>
    </>}
  </dialog>
}
