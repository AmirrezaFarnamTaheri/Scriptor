import { useCallback, useEffect, useRef, useState } from 'react'
import { pollingDelay, syncSeconds } from '../lib/collaborationPolling'

type Provider = 'Drive' | 'Docs' | 'Overleaf'
type Event = { time: number; message: string }
type History = { scope: string; events: Event[]; checked?: number }

/** Retain activity in the open workspace only. Never persist text or identities. */
export function useSyncMonitor(provider: Provider, scope: string) {
  const key = 'scriptor:sync-interval:' + provider
  const [seconds, setSeconds] = useState(() => {
    try { return syncSeconds(localStorage.getItem(key)) } catch { return 10 }
  })
  const [history, setHistory] = useState<History>({ scope, events: [] })
  const [temporary, setTemporary] = useState(false)
  const record = useCallback((message?: string) => {
    const time = Date.now()
    setHistory(previous => {
      const current = previous.scope === scope ? previous : { scope, events: [] }
      const events = message ? [{ time, message }, ...current.events].slice(0, 10) : current.events
      return { scope, events, checked: time }
    })
  }, [scope])
  const interval = useRef(seconds)
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; next: () => void; failures: number; since: number } | null>(null)
  const cancel = useCallback(() => {
    if (pending.current) clearTimeout(pending.current.timer)
    pending.current = null
  }, [])
  useEffect(() => cancel, [cancel])
  const schedule = useCallback((next: () => void, failures = 0, since = performance.now()) => {
    cancel()
    const delay = Math.max(0, since + pollingDelay(failures, interval.current) - performance.now())
    const timer = setTimeout(() => { pending.current = null; next() }, delay)
    pending.current = { timer, next, failures, since }
  }, [cancel])
  const applyInterval = useCallback((next: number) => {
    interval.current = next
    setSeconds(next)
    const waiting = pending.current
    if (waiting) schedule(waiting.next, waiting.failures, waiting.since)
  }, [schedule])

  useEffect(() => {
    const refresh = (event: StorageEvent) => {
      if (event.key !== key && event.key !== null) return
      try {
        if (event.storageArea !== window.localStorage) return
        // Another window may have changed it again while this event was queued.
        applyInterval(syncSeconds(window.localStorage.getItem(key)))
        setTemporary(false)
      } catch {
        // Keep the current schedule when storage is inaccessible.
      }
    }
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [key, applyInterval])

  const change = (value: string) => {
    const next = syncSeconds(value)
    applyInterval(next)
    try { localStorage.setItem(key, String(next)); setTemporary(false) } catch { setTemporary(true) }
  }
  return { provider, seconds, temporary, change, record, schedule, cancel,
    checked: history.scope === scope ? history.checked : undefined,
    events: history.scope === scope ? history.events : [] }
}
