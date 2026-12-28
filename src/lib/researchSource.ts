/** Markdown backlinks cannot establish usage of research sources. */
export function isResearchSource(path: string): boolean {
  return /\.(?:bib|bibtex|tex|ltx|latex|sty|cls|bst|bbl|ris|csl|typ|qmd|rmd)$/i.test(path.trim())
}
