import { useCallback, useEffect, useRef, useState } from 'react'
import { useSyncMonitor } from './useSyncMonitor'
import { collaborationPollSnapshot, collaborationPollRead, collaborationPollStart, collaborationPollStop } from '../bridge/commands/collaboration'
import type { CollaborationTransport } from '../bridge/commands/collaboration'
import { MAX_POLL_REQUESTS, pollingDelay } from '../lib/collaborationPolling'

type Listing = Awaited<ReturnType<typeof collaborationPollRead>>
/** A visible panel owns a finite native lease; stopping invalidates late results. */
export function useCollaborationPolling(folderId: string, vaultId: string | null, path: string | null, transport: CollaborationTransport, onListing: (listing: Listing, isCurrent: () => boolean) => void, autoStart = false, accountScope = '', doc?: { id: string; version: () => number | null; receive: (snapshot: unknown) => void }) {
  const fileId = doc?.id
  const monitor = useSyncMonitor(fileId ? 'Docs' : 'Drive', JSON.stringify([vaultId, folderId, accountScope, transport, path, fileId]))
  const { cancel, record, schedule } = monitor
  const seconds = useRef(monitor.seconds)
  useEffect(() => { seconds.current = monitor.seconds }, [monitor.seconds])
  const docReceiver = useRef(doc)
  useEffect(() => { docReceiver.current = doc }, [doc])
  const [active, setActive] = useState(false)
  const [starting, setStarting] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const generation = useRef(0)
  const pending = useRef(false)
  const halted = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lease = useRef<{ id: string; vaultId: string } | null>(null)
  const receive = useRef(onListing)
  const startRef = useRef<(() => Promise<void>) | null>(null)
  const autoEnabledRef = useRef(autoStart)
  const mounted = useRef(false)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => { receive.current = onListing }, [onListing])
  const release = useCallback(() => {
    const current = ++generation.current
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    cancel()
    const previous = lease.current
    lease.current = null
    if (previous) void collaborationPollStop(previous.id, previous.vaultId).catch(reason => { if (current === generation.current) setError(`Polling stopped locally, but native cleanup failed: ${String(reason)}`) })
  }, [cancel])
  const stop = useCallback(() => {
    release(); setActive(false); setStarting(pending.current)
    setStatus(pending.current ? 'Automatic checks were cancelled. Waiting for the submitted authorization to finish before another session can start.' : 'Automatic checks stopped.')
  }, [release])
  useEffect(() => {
    release()
    halted.current = false
    const current = generation.current
    void Promise.resolve().then(() => { if (current === generation.current) { setActive(false); setStarting(pending.current); setStatus(''); setError('') } })
    const hidden = () => {
      if (halted.current) return
      if (document.hidden) { stop(); setStatus('Automatic shared checks paused while this window is hidden.') }
      else if (autoEnabledRef.current) void startRef.current?.()
    }
    document.addEventListener('visibilitychange', hidden)
    return () => { release(); document.removeEventListener('visibilitychange', hidden) }
  }, [folderId, vaultId, path, transport, accountScope, fileId, stop, release])
  const start = useCallback(async () => {
    if (halted.current || !accountScope.trim() || !folderId || !vaultId || !path || document.hidden || pending.current || lease.current) return
    pending.current = true
    const current = ++generation.current
    setStarting(true); setError('')
    try {
      const session = await collaborationPollStart(folderId, vaultId, transport, fileId)
      if (current !== generation.current) { await collaborationPollStop(session.lease_id, vaultId); return }
      lease.current = { id: session.lease_id, vaultId }
      setActive(true); setStarting(false)
      let requests = 0, failures = 0
      const tick = async () => {
        if (current !== generation.current) return
        if (requests >= MAX_POLL_REQUESTS || Date.now() >= Date.parse(session.expires_at)) {
          release(); setActive(false)
          if (autoEnabledRef.current && !document.hidden) {
            setStatus('Refreshing the automatic shared-check lease…')
            timer.current = setTimeout(() => { void startRef.current?.() }, 1_000)
          } else setStatus('Polling session ended. Start another session explicitly to check again.')
          return
        }
        // An explicit review or write supersedes any older watch request,
        // including a delayed failure. Docs revision IDs are opaque.
        const version = docReceiver.current?.version()
        if (version === null) { schedule(() => { void tick() }, failures); return }
        const superseded = () => fileId && version !== docReceiver.current?.version()
        requests++
        try {
          if (fileId) {
            const snapshot = await collaborationPollSnapshot(session.lease_id, vaultId)
            if (current !== generation.current) return
            if (superseded()) { schedule(() => { void tick() }, failures); return }
            docReceiver.current?.receive(snapshot)
          } else {
            const listing = await collaborationPollRead(session.lease_id, vaultId)
            if (current !== generation.current) return
            receive.current(listing, () => current === generation.current && !document.hidden)
          }
          failures = 0; setError(''); record()
          setStatus(fileId ? 'Watching this document for saved changes.' : `Checked shared revisions. ${MAX_POLL_REQUESTS - requests} checks remain; session ends at ${new Date(session.expires_at).toLocaleTimeString()}. Conflicting changes require review.`)
        } catch (reason) {
          if (current !== generation.current) return
          if (superseded()) { schedule(() => { void tick() }, failures); return }
          failures++; setError(`Shared revisions could not be checked: ${String(reason)}`)
          if (failures >= 3) { halted.current = true; stop(); setStatus('Polling stopped after three consecutive failures. Check the connection and start a new session explicitly.'); return }
          setStatus(`Check failed; next attempt in ${pollingDelay(failures, seconds.current) / 1000} seconds.`)
        }
        if (current === generation.current) schedule(() => { void tick() }, failures)
      }
      void tick()
    } catch (reason) { if (current === generation.current) { setError(String(reason)); setStarting(false) } }
    finally {
      pending.current = false
      if (mounted.current) setStarting(false)
      // A cancelled, in-flight authorization may have prevented the new
      // folder's start attempt. Re-arm only the latest context, never a
      // retired lease and never after unmount or explicit Off.
      if (current !== generation.current && mounted.current && autoEnabledRef.current && !document.hidden) {
        void Promise.resolve().then(() => {
          if (mounted.current && autoEnabledRef.current && !pending.current && !lease.current)
            void startRef.current?.()
        })
      }
    }
  }, [folderId, vaultId, path, transport, accountScope, fileId, stop, release, record, schedule])
  useEffect(() => { startRef.current = start }, [start])
  useEffect(() => { autoEnabledRef.current = autoStart }, [autoStart])
  useEffect(() => {
    if (!autoStart) { halted.current = false; return }
    if (!accountScope.trim() || !folderId || !vaultId || !path || document.hidden) return
    let live = true
    void Promise.resolve().then(() => { if (live) void start() })
    return () => { live = false }
  }, [autoStart, folderId, vaultId, path, transport, accountScope, start])
  return { active, starting, status, error, start, stop, monitor }
}
