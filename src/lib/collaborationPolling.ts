export const MAX_POLL_REQUESTS = 900
export const SYNC_INTERVALS = [1, 2, 5, 10, 15, 30, 60, 120, 300]

export function syncSeconds(value: unknown): number {
  return SYNC_INTERVALS.find(seconds => seconds === value || String(seconds) === value) ?? 10
}

/** Failed attempts consume the same lease budget as successful checks. */
export function pollingDelay(failures: number, seconds = 10): number {
  const base = syncSeconds(seconds)
  if (failures <= 0) return base * 1000
  return Math.min(300_000, Math.max(10, base) * 1000 * 2 ** Math.min(5, Math.max(0, failures)))
}
