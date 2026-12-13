/** Conservative inbound revision cursor for short-lived connected collaboration sessions.
 * Reading a list does not mean applying it. Failed candidate IDs stay pending.
 * A review hold persists after the revision disappears from the "new" set. */
export class AutoRevisionInbox {
  private initialized = false
  private readonly seen = new Set<string>()
  private reviewRequired = false

  private anchor?: string
  private pending: string[] = []
  private paginated = false
  private gap = false

  /** Drive orders immutable revisions newest first. Process the contiguous
   * prefix oldest first, keeping the anchor until every candidate is handled. */
  observeNewest(ids: readonly string[], more: boolean): string[] {
    if (this.gap || this.reviewRequired) return []
    if (!this.initialized) {
      if (more && !ids.length) { this.gap = true; return [] }
      this.paginated = more
      this.anchor = ids[0]
      return this.observe(ids)
    }
    const boundary = this.anchor ? ids.indexOf(this.anchor) : -1
    if ((more || this.paginated) && boundary < 0) {
      this.gap = true
      return []
    }
    const bounded = more || this.paginated
    // Older rows can reappear when deletions shrink the history to one page.
    if (bounded) for (const id of ids.slice(boundary)) this.seen.add(id)
    const candidates = bounded ? ids.slice(0, boundary) : ids
    this.pending = [...candidates].reverse()
    this.advance()
    const fresh = this.observe(this.pending)
    if (!fresh.length) {
      this.anchor = ids[0]
      this.paginated = more
    }
    return fresh
  }

  get missingHistory(): boolean { return this.gap }

  observe(ids: readonly string[], limit = 5): string[] {
    if (!this.initialized) {
      this.initialized = true
      for (const id of ids) this.seen.add(id)
      return []
    }
    if (this.reviewRequired) return []
    const queued = new Set<string>()
    return ids.filter(id => {
      if (this.seen.has(id) || queued.has(id)) return false
      queued.add(id)
      return true
    }).slice(0, Math.max(0, Math.min(10, limit)))
  }

  private advance(): void {
    while (this.pending.length && this.seen.has(this.pending[0])) {
      this.anchor = this.pending.shift()
    }
  }

  markHandled(id: string): void {
    this.seen.add(id)
    this.advance()
  }
  blockForReview(): void { this.reviewRequired = true }
  releaseReview(): void { this.reviewRequired = false }
  get canPublish(): boolean { return this.initialized && !this.reviewRequired && !this.gap }

  reset(): void {
    this.initialized = false
    this.reviewRequired = false
    this.anchor = undefined
    this.pending = []
    this.paginated = false
    this.gap = false
    this.seen.clear()
  }
}
