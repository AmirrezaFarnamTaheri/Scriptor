export const MAX_POLL_REQUESTS = 90
/** Failed attempts consume the same lease budget as successful checks. */
export function pollingDelay(failures: number): number {
  return Math.min(300_000, 10_000 * 2 ** Math.min(5, Math.max(0, failures)))
}
