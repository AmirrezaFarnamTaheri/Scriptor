/**
 * Bridge layer for plugin state persistence.
 */
import { invoke } from '@tauri-apps/api/core'
import { isNativeBridgeAvailable } from './platform.ts'
import { DEFAULT_ENABLED_PLUGINS } from '../context/plugin-defaults.ts'

type NativePluginState = {
  enabledPlugins: string[]
  disabledPlugins: string[]
  settings?: Record<string, Record<string, unknown>>
}

export async function setPluginCapabilityEnabled(capabilityId: string, enabled: boolean, expectedVaultId?: string | null): Promise<void> {
  if (!isNativeBridgeAvailable()) return
  if (!capabilityId) throw new Error('capabilityId is required for vault-backed plugin state')
  await invoke('plugin_state_set_enabled', { capabilityId, enabled, expectedVaultId })
}

export async function savePluginState(enabledIds: Set<string> | string[], capabilityId?: string): Promise<void> {
  if (!capabilityId) throw new Error('capabilityId is required for vault-backed plugin state')
  await setPluginCapabilityEnabled(capabilityId, Array.from(enabledIds).includes(capabilityId))
}

export async function loadPluginState(expectedVaultId?: string | null): Promise<Set<string> | null> {
  if (!isNativeBridgeAvailable()) return null
  const state = await invoke<NativePluginState>('plugin_state_get', { expectedVaultId })
  const enabled = new Set(DEFAULT_ENABLED_PLUGINS)
  for (const id of state.enabledPlugins) if (id !== AGENT_ACCESS_CAPABILITY) enabled.add(id)
  for (const id of state.disabledPlugins) enabled.delete(id)
  return enabled
}

const AGENT_ACCESS_CAPABILITY = 'scriptor.mcp'
const AGENT_ACCESS_MODES = ['off', 'read-only', 'draft', 'write-approved'] as const
export type AgentAccessMode = (typeof AGENT_ACCESS_MODES)[number]

const LEGACY_HIBERNATE_KEY = 'scriptor:hibernate-mcp'

/** Access is local to this user and vault. Carry a previous pause forward
 * only after the native vault is open and can persist it. */
export async function loadAgentAccessMode(expectedVaultId: string): Promise<AgentAccessMode> {
  const paused = localStorage.getItem(LEGACY_HIBERNATE_KEY) === 'true'
  if (!isNativeBridgeAvailable()) return paused ? 'off' : 'read-only'
  if (paused) {
    await saveAgentAccessMode('off', expectedVaultId)
    localStorage.removeItem(LEGACY_HIBERNATE_KEY)
    return 'off'
  }
  const state = await invoke<NativePluginState>('plugin_state_get', { expectedVaultId })
  if (state.disabledPlugins.includes(AGENT_ACCESS_CAPABILITY)) return 'off'
  const mode = state.settings?.[AGENT_ACCESS_CAPABILITY]?.mode
  if (!Object.hasOwn(state.settings ?? {}, AGENT_ACCESS_CAPABILITY)) return 'read-only'
  return AGENT_ACCESS_MODES.find(candidate => candidate === mode) ?? 'off'
}

export async function saveAgentAccessMode(mode: AgentAccessMode, expectedVaultId: string): Promise<void> {
  if (!isNativeBridgeAvailable()) return
  const target = { capabilityId: AGENT_ACCESS_CAPABILITY, expectedVaultId }
  await invoke('plugin_state_set_setting', { ...target, key: 'mode', value: mode })
}
