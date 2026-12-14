import { withStableVaultSessionRead } from '../../lib/vaultSessionLock'
import {
  vaultLoadConfig as loadVaultConfigUncoordinated,
  vaultLoadSnippets as loadVaultSnippetsUncoordinated,
} from './vault'
import { indexerListNoteSummaries as listNoteSummariesUncoordinated } from './indexer'

export function vaultLoadConfig(expectedVaultId?: string | null) {
  return withStableVaultSessionRead(() => loadVaultConfigUncoordinated(expectedVaultId))
}

export function vaultLoadSnippets(expectedVaultId: string) {
  return withStableVaultSessionRead(() => loadVaultSnippetsUncoordinated(expectedVaultId))
}

export function indexerListNoteSummaries(expectedVaultId: string) {
  return withStableVaultSessionRead(() => listNoteSummariesUncoordinated(expectedVaultId))
}
