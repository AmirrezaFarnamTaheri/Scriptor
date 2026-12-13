import { invoke } from '@tauri-apps/api/core'
import { requireNative } from '../native'
import { authorizeSensitiveOperation } from './authorization'
import { overleafProjectId, overleafFilePath, parseOverleafSnapshot, type OverleafSnapshot } from '../../lib/overleaf'
export async function overleafRead(vaultId: string, project: string, path: string): Promise<OverleafSnapshot> {
  requireNative()
  const projectId = overleafProjectId(project); overleafFilePath(path)
  const authorizationToken = await authorizeSensitiveOperation('git_pull', `overleaf:read:${projectId}:${path}`)
  return parseOverleafSnapshot(await invoke('overleaf_read', { projectId, path, expectedVaultId: vaultId, authorizationToken }))
}
export async function overleafPush(vaultId: string, project: string, path: string, content: string, snapshot: OverleafSnapshot): Promise<OverleafSnapshot> {
  requireNative()
  const projectId = overleafProjectId(project); overleafFilePath(path); parseOverleafSnapshot(snapshot)
  if (new TextEncoder().encode(content).length > 2 * 1024 * 1024 || content.includes('\0')) throw new Error('Source exceeds 2 MiB or contains binary data')
  const authorizationToken = await authorizeSensitiveOperation('git_push', `overleaf:push:${projectId}:${path}:${snapshot.head}`)
  return parseOverleafSnapshot(await invoke('overleaf_push', { projectId, path, content, expectedHead: snapshot.head, expectedRemoteHash: snapshot.content_hash, expectedVaultId: vaultId, authorizationToken }))
}

/** One approval covers read checks for this exact file only. A push always needs a separate grant. */
export function watchOverleafFile(vaultId: string, project: string, remotePath: string) {
  const projectId = overleafProjectId(project)
  const path = overleafFilePath(remotePath)
  let lease: string | null = null
  let previous: OverleafSnapshot | null = null
  let expires = 0
  let closed = false
  const stop = () => {
    closed = true
    if (lease) void invoke('collaboration_poll_stop', { leaseId: lease, expectedVaultId: vaultId }).catch(() => {
      // The native read-only grant also expires independently after 15 minutes.
    })
    lease = null
  }
  const read = async () => {
    if (Date.now() >= expires) lease = null
    const authorizationToken = lease ? null : await authorizeSensitiveOperation('git_pull', `overleaf:watch:${projectId}:${path}`)
    if (closed) throw new Error('Overleaf check cancelled')
    const started = Date.now()
    const result = await invoke<(OverleafSnapshot & { watch_id?: string }) | null>('overleaf_read', {
      projectId, path, expectedVaultId: vaultId, authorizationToken, watch: true, watchId: lease, knownHead: lease ? previous?.head : null,
    })
    if (result === null && lease && previous && !closed) return previous
    if (!lease) expires = started + 899_000
    lease = result?.watch_id ?? null
    if (closed) { stop(); throw new Error('Overleaf check cancelled') }
    previous = parseOverleafSnapshot(result)
    return previous
  }
  return { read, stop }
}
