import { useSyncExternalStore } from 'react'

type Completion = { id: string; label: string; destination: string; status: string; finished: number }
const recent = new Map<string, Completion[]>()
const empty: Completion[] = []
const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function recordPublication(vaultId: string, label: string, destination: string, success: boolean) {
  const row = { id: crypto.randomUUID(), label, destination, status: success ? 'success' : 'error', finished: Date.now() }
  recent.set(vaultId, [row, ...(recent.get(vaultId) ?? [])].slice(0, 20))
  listeners.forEach(listener => listener())
}

export function usePublicationHistory(vaultId: string) {
  return useSyncExternalStore(subscribe, () => recent.get(vaultId) ?? empty)
}
