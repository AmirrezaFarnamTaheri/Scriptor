import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import { assertVaultRelativePath, type McpVaultContext } from './runtime.ts'

const execFileAsync = promisify(execFile)

function resolveCliBinary(): string {
  return process.env.SCRIPTOR_CLI?.trim() || 'scriptor'
}

/** Reject values that the CLI would otherwise parse as flags. */
function assertSafeCliValue(value: string, name: string): string {
  if (value.startsWith('-')) {
    throw new Error(`${name} must not start with "-"`)
  }
  return value
}

async function runCliJson<T>(args: string[]): Promise<T> {
  const binary = resolveCliBinary()
  const { stdout } = await execFileAsync(binary, args, {
    cwd: process.cwd(),
    env: process.env,
    timeout: 30_000,
    maxBuffer: 10 * 1024 * 1024,
  })
  return JSON.parse(stdout) as T
}

export async function cliAgentAccess(vaultPath: string): Promise<boolean> {
  const result = await runCliJson<{ enabled: boolean }>(['agent-access', vaultPath])
  return result.enabled === true
}

export function createCliVaultContext(vaultPath: string): McpVaultContext {
  return {
    vaultId: vaultPath,
    search: async (query, limit = 25) => {
      const hits = await runCliJson<Array<{ path: string; title: string; snippet: string }>>([
        'search',
        vaultPath,
        assertSafeCliValue(query, 'query'),
        '--limit',
        String(limit),
      ])
      return hits
    },
    readNote: async (path) => {
      assertVaultRelativePath(path)
      const document = await runCliJson<{ metadata: { title: string; content_hash: string }; markdown: string }>([
        'read',
        vaultPath,
        '--note',
        assertSafeCliValue(path, 'path'),
      ])
      return document
    },
    backlinks: async (path) => {
      assertVaultRelativePath(path)
      return runCliJson<unknown[]>(['backlinks', vaultPath, '--note', assertSafeCliValue(path, 'path')])
    },
    brokenLinks: async () => {
      const diagnostics = await runCliJson<{
        issues: Array<{ kind: string; path: string; detail: string; line: number | null }>
      }>(['health-diagnostics', vaultPath])
      return diagnostics.issues.filter((issue) => issue.kind === 'broken_link')
    },
    exportGraph: (path, depth = 1) => runCliJson(['graph', vaultPath, '--depth', String(depth),
      ...(path ? ['--note', assertSafeCliValue(assertVaultRelativePath(path), 'path')] : [])]),
    traverseGraph: (path, depth = 2) => runCliJson(['traverse-graph', vaultPath, '--in-process',
      '--note', assertSafeCliValue(assertVaultRelativePath(path), 'path'), '--depth', String(depth)]),
  }
}

export function resolveStdioVaultPath(): string | null {
  const value = process.env.SCRIPTOR_VAULT?.trim()
  return value && value.length > 0 ? value : null
}
