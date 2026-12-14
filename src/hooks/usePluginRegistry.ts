import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  PluginHost,
  PluginRegistry,
  collectContributions,
  createVaultQueryAdapter,
  listBundledMarketplaceCatalog,
  loadAllBundledManifests,
  runtimeConsoleManifest,
  loadMarketplaceCatalog,
  resolveMarketplaceManifest,
  type MarketplaceListing,
  type PluginConsent,
  type ReadOnlyVaultQuery,
} from '@scriptor/plugin-api'

import {
  indexerBacklinks,
  indexerSearch,
  vaultHealthDiagnostics,
  vaultReadNote,
} from '../bridge/commands'
import { loadPluginState, setPluginCapabilityEnabled } from '../bridge/plugin'
import { expectRecord, expectStringArray } from '../lib/runtimeSchema'
import { readVersionedStorage, writeVersionedStorage } from '../lib/versionedStorage'

const PLUGIN_CONSENT_STORAGE_KEY = 'scriptor:plugins:consent'
const PLUGIN_CONSENT_SCHEMA_VERSION = 1

function validatePluginConsents(value: unknown): Record<string, PluginConsent> {
  const record = expectRecord(value, 'plugin consent store')
  return Object.fromEntries(
    Object.entries(record).map(([pluginId, rawConsent]) => {
      const consent = expectRecord(rawConsent, `plugin consent ${pluginId}`)
      const grantedPermissions = expectStringArray(
        consent.grantedPermissions,
        `plugin consent ${pluginId}.grantedPermissions`,
      ) as PluginConsent['grantedPermissions']
      const allowedVaultIds = expectStringArray(
        consent.allowedVaultIds,
        `plugin consent ${pluginId}.allowedVaultIds`,
      )
      const allowlistedHosts =
        consent.allowlistedHosts === undefined
          ? []
          : expectStringArray(consent.allowlistedHosts, `plugin consent ${pluginId}.allowlistedHosts`)
      const networkAccess = consent.networkAccess === 'allowlist' ? 'allowlist' : 'blocked'
      const reviewedAt = typeof consent.reviewedAt === 'string' ? consent.reviewedAt : undefined
      return [pluginId, { grantedPermissions, allowedVaultIds, allowlistedHosts, networkAccess, reviewedAt }]
    }),
  )
}

function readInitialPolicies(): Record<string, PluginConsent> {
  try {
    return readVersionedStorage({
      key: PLUGIN_CONSENT_STORAGE_KEY,
      schemaVersion: PLUGIN_CONSENT_SCHEMA_VERSION,
      fallback: {},
      validate: validatePluginConsents,
    })
  } catch {
    return {}
  }
}

function readInitialSafeMode(): boolean {
  try {
    return window.sessionStorage.getItem('scriptor.plugins.safeMode') === 'true'
  } catch {
    return false
  }
}

export function usePluginRegistry(
  activeVaultId: string | null,
  options: { marketplaceActive?: boolean } = {},
) {
  const vaultOpen = activeVaultId !== null
  const [registry] = useState(() => new PluginRegistry(readInitialSafeMode(), readInitialPolicies()))
  const [revision, setRevision] = useState(0)
  const [manifestsReady, setManifestsReady] = useState(false)
  const nativeStateMutationRevision = useRef(0)

  const bump = useCallback(() => setRevision((value) => value + 1), [])
  const markNativeMutation = useCallback(() => {
    nativeStateMutationRevision.current += 1
  }, [])

  useEffect(() => {
    let cancelled = false
    void loadAllBundledManifests()
      .then((manifests) => {
        if (cancelled) return
        for (const manifest of [...manifests, runtimeConsoleManifest]) {
          if (!registry.has(manifest.id)) {
            registry.register(manifest)
          }
        }
        for (const [pluginId, consent] of Object.entries(readInitialPolicies())) {
          if (!registry.has(pluginId) || registry.getConsent(pluginId)) continue
          registry.setConsent(pluginId, consent)
        }
        setManifestsReady(true)
        bump()
      })
      .catch(() => {
        if (!cancelled) setManifestsReady(true)
      })
    return () => {
      cancelled = true
    }
  }, [bump, registry])

  useEffect(() => {
    if (!manifestsReady || !activeVaultId) return
    let cancelled = false
    const observedMutationRevision = nativeStateMutationRevision.current
    void loadPluginState(activeVaultId)
      .then((enabledCapabilities) => {
        if (
          cancelled
          || !enabledCapabilities
          || observedMutationRevision !== nativeStateMutationRevision.current
        ) return
        let changed = false
        for (const plugin of registry.listAll()) {
          const capabilityId = plugin.manifest.capabilityId
          if (!capabilityId) continue
          const shouldEnable = enabledCapabilities.has(capabilityId) && registry.canEnable(plugin.manifest.id, activeVaultId)
          if (plugin.enabled !== shouldEnable) {
            registry.setEnabled(plugin.manifest.id, shouldEnable, activeVaultId)
            changed = true
          }
        }
        if (changed) bump()
      })
      .catch((error) => {
        console.error('Failed to restore native plugin capability state', error)
      })
    return () => {
      cancelled = true
    }
  }, [activeVaultId, bump, manifestsReady, registry])

  const vaultQuery = useMemo<ReadOnlyVaultQuery | null>(() => {
    if (!vaultOpen) return null
    return createVaultQueryAdapter({
      search: async (query, limit) => {
        const hits = await indexerSearch(query, limit ?? 10, activeVaultId)
        return hits.map((hit) => ({
          path: hit.path,
          title: hit.title,
          snippet: hit.snippet,
        }))
      },
      readNote: async (path) => {
        const note = await vaultReadNote(path, activeVaultId)
        return {
          path,
          title: note.metadata.title,
          markdown: note.markdown,
        }
      },
      backlinks: async (path) => {
        const hits = await indexerBacklinks(path, activeVaultId)
        return hits.map((hit) => ({
          fromPath: hit.from_path,
          fromTitle: hit.from_title,
          line: hit.line,
        }))
      },
      healthIssues: async () => {
        const diagnostics = await vaultHealthDiagnostics(activeVaultId)
        return diagnostics.issues
      },
    })
  }, [activeVaultId, vaultOpen])

  const snapshot = useMemo(() => registry.getSnapshot(), [registry, revision]) // eslint-disable-line react-hooks/exhaustive-deps
  const enabledPlugins = useMemo(
    () => registry.listEnabledForVault(activeVaultId),
    [activeVaultId, registry, revision], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const plugins = useMemo(() => registry.listAll(), [registry, revision]) // eslint-disable-line react-hooks/exhaustive-deps
  const contributions = useMemo(() => collectContributions(enabledPlugins, {
    vaultId: activeVaultId,
    safeMode: snapshot.safeMode,
    policies: Object.fromEntries(enabledPlugins.map(plugin => [plugin.manifest.id, registry.defaultPolicy(plugin.manifest.id)])),
  }), [activeVaultId, enabledPlugins, registry, snapshot.safeMode])

  const canExecutePluginCommand = useCallback(
    (pluginId: string, permission: import('@scriptor/core/contracts/plugin').PluginPermission['permission']) => {
      const plugin = registry.get(pluginId)
      if (!plugin?.enabled || !registry.canEnable(pluginId, activeVaultId)) return false
      const policy = registry.defaultPolicy(pluginId)
      if (!policy?.grantedPermissions.includes(permission)) return false
      if (permission === 'read' || permission === 'write-approved') {
        return Boolean(activeVaultId && policy.allowedVaultIds.includes(activeVaultId))
      }
      return true
    },
    [activeVaultId, registry, revision], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const pluginHosts = useMemo(
    () =>
      enabledPlugins.map((plugin) => ({
        pluginId: plugin.manifest.id,
        host: new PluginHost(
          registry.defaultPolicy(plugin.manifest.id) ?? {
            pluginId: plugin.manifest.id,
            enabled: false,
            grantedPermissions: [],
            allowedVaultIds: [],
            networkAccess: 'blocked',
            allowlistedHosts: [],
          },
          activeVaultId,
          vaultQuery,
        ),
      })),
    [activeVaultId, enabledPlugins, registry, vaultQuery],
  )

  const setSafeMode = useCallback(
    (enabled: boolean) => {
      registry.setSafeMode(enabled)
      try {
        window.sessionStorage.setItem('scriptor.plugins.safeMode', String(enabled))
      } catch {
        // ignore storage failures
      }
      bump()
    },
    [bump, registry],
  )

  const setPluginEnabled = useCallback(
    async (pluginId: string, enabled: boolean): Promise<boolean> => {
      const plugin = registry.get(pluginId)
      if (!plugin) return false
      if (enabled && !registry.canEnable(pluginId, activeVaultId)) {
        bump()
        return false
      }

      const capabilityId = plugin.manifest.capabilityId
      try {
        if (capabilityId) {
          markNativeMutation()
          await setPluginCapabilityEnabled(capabilityId, enabled, activeVaultId)
        }
        const changed = registry.setEnabled(pluginId, enabled, activeVaultId)
        if (!changed && capabilityId && enabled) {
          markNativeMutation()
          await setPluginCapabilityEnabled(capabilityId, false, activeVaultId)
        }
        bump()
        return changed
      } catch (error) {
        console.error(`Failed to ${enabled ? 'enable' : 'disable'} plugin ${pluginId}`, error)
        bump()
        return false
      }
    },
    [activeVaultId, bump, markNativeMutation, registry],
  )

  const setPluginConsent = useCallback(
    async (pluginId: string, consent: PluginConsent) => {
      const previousConsent = registry.getConsent(pluginId)
      const pluginManifest = registry.get(pluginId)?.manifest
      const wasEnabled = registry.get(pluginId)?.enabled === true
      const requiredPermissions = new Set(
        pluginManifest?.permissions.filter((entry) => !entry.optional).map((entry) => entry.permission) ?? [],
      )
      const requestedRequired = consent.grantedPermissions.filter((permission) =>
        requiredPermissions.has(permission),
      )
      const previousRequired = previousConsent?.grantedPermissions.filter((permission) =>
        requiredPermissions.has(permission),
      ) ?? []
      const mergedConsent: PluginConsent = previousConsent
        ? {
            ...previousConsent,
            ...consent,
            grantedPermissions: Array.from(new Set([...previousRequired, ...requestedRequired])),
            allowedVaultIds: Array.from(
              new Set([...previousConsent.allowedVaultIds, ...consent.allowedVaultIds]),
            ),
          }
        : { ...consent, grantedPermissions: requestedRequired }
      registry.setConsent(pluginId, mergedConsent)
      const plugin = registry.get(pluginId)
      const needsNativeDisable = wasEnabled && plugin?.manifest.capabilityId && !plugin.enabled

      if (needsNativeDisable) {
        try {
          markNativeMutation()
          await setPluginCapabilityEnabled(plugin.manifest.capabilityId!, false, activeVaultId)
        } catch (error) {
          console.error(`Failed to synchronize consent for plugin ${pluginId}`, error)
          if (previousConsent) {
            registry.setConsent(pluginId, previousConsent)
            registry.setEnabled(pluginId, true, activeVaultId)
          }
          bump()
          return
        }
      }

      writeVersionedStorage(
        PLUGIN_CONSENT_STORAGE_KEY,
        PLUGIN_CONSENT_SCHEMA_VERSION,
        registry.exportConsents(),
      )
      bump()
    },
    [activeVaultId, bump, markNativeMutation, registry],
  )

  const revokePluginConsent = useCallback(
    async (pluginId: string) => {
      const plugin = registry.get(pluginId)
      const previousConsent = registry.getConsent(pluginId)
      if (!previousConsent) return

      const remainingVaultIds = activeVaultId
        ? previousConsent.allowedVaultIds.filter((vaultId) => vaultId !== activeVaultId)
        : []

      if (activeVaultId && remainingVaultIds.length > 0) {
        try {
          if (plugin?.manifest.capabilityId) {
            markNativeMutation()
            await setPluginCapabilityEnabled(plugin.manifest.capabilityId, false, activeVaultId)
          }
        } catch (error) {
          console.error(`Failed to disable native capability while revoking ${pluginId}`, error)
          return
        }
        registry.setConsent(pluginId, {
          ...previousConsent,
          allowedVaultIds: remainingVaultIds,
        })
        writeVersionedStorage(
          PLUGIN_CONSENT_STORAGE_KEY,
          PLUGIN_CONSENT_SCHEMA_VERSION,
          registry.exportConsents(),
        )
        bump()
        return
      }

      try {
        if (plugin?.manifest.capabilityId) {
          markNativeMutation()
          await setPluginCapabilityEnabled(plugin.manifest.capabilityId, false, activeVaultId)
        }
      } catch (error) {
        console.error(`Failed to disable native capability while revoking ${pluginId}`, error)
        return
      }
      registry.revokeConsent(pluginId)
      writeVersionedStorage(
        PLUGIN_CONSENT_STORAGE_KEY,
        PLUGIN_CONSENT_SCHEMA_VERSION,
        registry.exportConsents(),
      )
      bump()
    },
    [activeVaultId, bump, markNativeMutation, registry],
  )

  const [marketplaceCatalog, setMarketplaceCatalog] = useState<MarketplaceListing[]>(() =>
    listBundledMarketplaceCatalog(),
  )
  const remoteCatalogRequested = useRef(false)

  useEffect(() => {
    if (!options.marketplaceActive || remoteCatalogRequested.current) return
    const remoteUrl =
      typeof import.meta.env.VITE_SCRIPTOR_PLUGIN_MARKETPLACE_URL === 'string'
        ? import.meta.env.VITE_SCRIPTOR_PLUGIN_MARKETPLACE_URL
        : null
    if (!remoteUrl?.trim()) return
    remoteCatalogRequested.current = true
    void loadMarketplaceCatalog(remoteUrl)
      .then(setMarketplaceCatalog)
      .catch(() => {
        remoteCatalogRequested.current = false
      })
  }, [options.marketplaceActive])

  const installFromMarketplace = useCallback(
    async (listingId: string) => {
      const listing = marketplaceCatalog.find((entry) => entry.id === listingId)
      if (!listing) {
        throw new Error(`unknown marketplace listing: ${listingId}`)
      }
      if (registry.has(listing.id)) {
        await setPluginEnabled(listing.id, false)
        return
      }
      const manifest = await resolveMarketplaceManifest(listing)
      const result = registry.register(manifest)
      if (!result.ok) {
        throw new Error(result.errors.join('; '))
      }
      bump()
    },
    [bump, marketplaceCatalog, registry, setPluginEnabled],
  )

  return {
    snapshot,
    contributions,
    vaultQuery,
    pluginHosts,
    pluginPolicies: Object.fromEntries(
      plugins.map((plugin) => [plugin.manifest.id, registry.defaultPolicy(plugin.manifest.id)]),
    ),
    activeVaultId,
    setSafeMode,
    setPluginEnabled,
    setPluginConsent,
    revokePluginConsent,
    installFromMarketplace,
    marketplaceCatalog,
    plugins,
    activePlugins: enabledPlugins,
    canExecutePluginCommand,
    manifestsReady,
  }
}
