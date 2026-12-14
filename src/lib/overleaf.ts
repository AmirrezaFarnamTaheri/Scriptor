export interface OverleafSnapshot { author?: string; head: string; content: string | null; content_hash: string | null }
export function overleafProjectId(value: string): string {
  const input = value.trim()
  const id = /^[a-zA-Z0-9_-]{6,64}$/.test(input) ? input : /^https:\/\/(?:www\.overleaf\.com\/project\/|git\.overleaf\.com\/)([a-zA-Z0-9_-]{6,64})\/?$/.exec(input)?.[1]
  if (!id) throw new Error('Use an Overleaf Cloud project ID or its official project URL without credentials or query parameters.')
  return id
}
export function overleafFilePath(value: string): string {
  if (new TextEncoder().encode(value).length > 1024 || /[\\:%\x00-\x1f\x7f-\x9f]/.test(value) || value.split('/').some(part => !part || part.startsWith('.') || /[. ]$/.test(part)) || !/\.(tex|ltx|bib)$/i.test(value)) throw new Error('Select a literal relative .tex, .ltx or .bib project file without hidden folders or parent paths.')
  return value
}
export function parseOverleafSnapshot(value: unknown): OverleafSnapshot {
  if (!value || typeof value !== 'object') throw new Error('Invalid Overleaf snapshot')
  const item = value as Record<string, unknown>
  if (typeof item.head !== 'string' || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(item.head) || !(item.content === null && item.content_hash === null || typeof item.content === 'string' && new TextEncoder().encode(item.content).length <= 2 * 1024 * 1024 && !item.content.includes('\0') && typeof item.content_hash === 'string' && /^[a-f0-9]{64}$/.test(item.content_hash))) throw new Error('Invalid Overleaf snapshot')
  const author = typeof item.author === 'string' ? item.author.trim().slice(0, 100) : ''
  return { ...(author ? { author } : {}), head: item.head, content: item.content as string | null, content_hash: item.content_hash as string | null }
}

export function projectRevision(snapshot: OverleafSnapshot): string {
  return `project revision ${snapshot.head.slice(0, 10)}` + (snapshot.author ? ' · commit by ' + snapshot.author : '')
}

/** The open editor owns the last common text across panel/background handoffs. */
export function createOverleafBaseline() {
  let value: { key: string; content: string } | null = null
  return {
    read: (key: string) => value?.key === key ? value.content : null,
    set(key: string, content: string) { value = { key, content } },
    clear() { value = null },
  }
}
export type OverleafBaseline = ReturnType<typeof createOverleafBaseline>
