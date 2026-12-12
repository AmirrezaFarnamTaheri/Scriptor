import type { PluginManifest } from '@scriptor/core'

export const vaultLintManifest: PluginManifest = {
  id: 'scriptor-vault-lint',
  name: 'Vault Lint',
  version: '1.0.0',
  publisher: 'Scriptor',
  description:
    'Vault lint summaries and Foam-style CLI rules (missing-heading, stale-definitions) with optional --fix.',
  activation: ['on-vault-open', 'manual'],
  capabilities: ['inspector-widget', 'vault-health-check', 'command'],
  permissions: [{ permission: 'read', reason: 'Read derived vault diagnostics through command contracts' }],
  contributes: {
    inspectorWidgets: [
      {
        id: 'vault-lint-summary',
        label: 'Vault lint summary',
        placement: 'vault',
      },
    ],
    vaultHealthChecks: [
      { id: 'broken-links', label: 'Broken links', severity: 'warning' },
      { id: 'duplicate-titles', label: 'Duplicate titles', severity: 'warning' },
      { id: 'orphan-assets', label: 'Orphan assets', severity: 'info' },
      { id: 'missing-heading', label: 'Missing h1 heading', severity: 'warning' },
      { id: 'stale-definitions', label: 'Stale wikilink definitions', severity: 'warning' },
    ],
    commands: [
      {
        commandId: 'vault.health.diagnostics',
        label: 'Run vault lint',
        category: 'Vault',
        permission: 'read',
      },
      {
        commandId: 'vault.lint',
        label: 'Lint vault (CLI)',
        category: 'Vault',
        permission: 'read',
      },
    ],
  },
}

export function summarizeLintIssues(issues: ReadonlyArray<{ kind: string }>) {
  const counts = { brokenLinks: 0, duplicateTitles: 0, orphanAssets: 0, missingHeadings: 0, staleDefinitions: 0, total: issues.length }
  for (const { kind } of issues) {
    switch (kind) {
      case 'broken_link': counts.brokenLinks++; break
      case 'duplicate_title': counts.duplicateTitles++; break
      case 'orphan_asset': counts.orphanAssets++; break
      case 'missing_heading': counts.missingHeadings++; break
      case 'stale_definitions': counts.staleDefinitions++; break
    }
  }
  return counts
}
