export interface FrontmatterAnalysis {
  valid: boolean
  error?: string
  /** 1-based line numbers to highlight in the gutter */
  warningLines: number[]
}

/**
 * Checks if markdown begins with a valid YAML frontmatter block delimiter.
 */
export function hasFrontmatter(markdown: string): boolean {
  return /^\uFEFF?---[ \t]*\r?\n/.test(markdown)
}

/** Match a whole, unindented delimiter. Indented rules can belong to block scalars. */
export function isFrontmatterEnd(line: string): boolean {
  return /^(?:---|\.\.\.)[ \t]*\r?$/.test(line)
}

export function extractFrontmatterYaml(markdown: string): string | null {
  if (!hasFrontmatter(markdown)) return null
  const start = markdown.indexOf('\n') + 1
  let offset = start
  while (offset < markdown.length) {
    const next = markdown.indexOf('\n', offset)
    if (isFrontmatterEnd(markdown.slice(offset, next < 0 ? undefined : next))) {
      return markdown.slice(start, offset).replace(/\r?\n$/, '')
    }
    if (next < 0) break
    offset = next + 1
  }
  return null
}

/**
 * Parses scalar key-value frontmatter fields used for inspector previews and metadata cards.
 */
export function parseSimpleFrontmatter(markdown: string): Record<string, string> {
  const yaml = extractFrontmatterYaml(markdown)
  if (!yaml) return {}
  const fields: Record<string, string> = {}
  for (const line of yaml.split('\n')) {
    const keyValue = line.replace(/\r$/, '').match(/^([\p{L}\p{N}_-]+):[ \t]*(.*)$/u)
    if (keyValue) {
      fields[keyValue[1]] = keyValue[2].trim()
    }
  }
  return fields
}

/**
 * Analyzes frontmatter syntax and reports 1-based line numbers with invalid syntax.
 * Mirrors `crates/indexer/src/parse.rs` frontmatter validation for live editor feedback.
 */
export function analyzeFrontmatter(markdown: string): FrontmatterAnalysis {
  const source = markdown.replace(/^\uFEFF/, '')
  if (!hasFrontmatter(markdown)) {
    return { valid: true, warningLines: [] }
  }

  const lines = source.split(/\r?\n/)
  if (lines.length < 2) {
    return { valid: false, error: 'unterminated frontmatter', warningLines: [1] }
  }

  let endIndex = -1
  for (let index = 1; index < lines.length; index += 1) {
    if (isFrontmatterEnd(lines[index])) {
      endIndex = index
      break
    }
  }

  if (endIndex === -1) {
    return { valid: false, error: 'unterminated frontmatter', warningLines: [1] }
  }

  const warningLines: number[] = []
  for (let index = 1; index < endIndex; index += 1) {
    const line = lines[index]
    const trimmed = line.trim()
    if (trimmed.length === 0 || trimmed.startsWith('#')) {
      continue
    }
    // Block-sequence items (`- item`) and indented continuation lines are
    // valid YAML without a `key:` separator.
    if (/^\s*-(\s|$)/.test(line) || /^\s/.test(line)) {
      continue
    }
    if (!trimmed.includes(':')) {
      warningLines.push(index + 1)
    }
  }

  if (warningLines.length > 0) {
    return { valid: false, error: 'invalid frontmatter syntax', warningLines }
  }

  return { valid: true, warningLines: [] }
}
