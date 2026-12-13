import type { McpMode } from '@scriptor/core/contracts/mcp'

import type { McpToolContribution } from '@scriptor/core/contracts/plugin'
import { MCP_TOOL_INPUT_SCHEMAS } from './tool-schemas.generated.ts'
import { modeAllowsTool } from './permissions.ts'
import { allMcpTools } from './runtime.ts'

/** Explicit tool → minimum mode map (OpenAlgo-style scope registry). */
export const TOOL_SCOPES: Record<string, McpMode> = Object.fromEntries(
  allMcpTools().map((tool) => [tool.name, tool.modeRequired]),
)

export function toolRequiredMode(toolName: string): McpMode | null {
  return Object.hasOwn(TOOL_SCOPES, toolName) ? TOOL_SCOPES[toolName] : null
}

/** Returns tool names registered in runtime but missing from TOOL_SCOPES (should stay empty). */
export function auditToolScopeDrift(): string[] {
  const registered = new Set(allMcpTools().map((tool) => tool.name))
  const scoped = new Set(Object.keys(TOOL_SCOPES))
  const drift: string[] = []
  for (const name of registered) {
    if (!scoped.has(name)) drift.push(`missing scope: ${name}`)
  }
  for (const name of scoped) {
    if (!registered.has(name)) drift.push(`stale scope: ${name}`)
  }
  return drift
}

// Discovery and execution must agree. Reserve every built-in name even if
// the current vault cannot run it, and reject ambiguous extension names.
export function permittedPluginTools(mode: McpMode, tools: readonly McpToolContribution[],
  allowed: (id: string, permission: NonNullable<McpToolContribution['permission']>) => boolean) {
  const byName = new Map<string, McpToolContribution>()
  const seen = new Set<string>()
  for (const tool of tools) {
    if (!tool.name || toolRequiredMode(tool.name)) continue
    if (seen.has(tool.name)) { byName.delete(tool.name); continue }
    seen.add(tool.name)
    if (!tool.pluginId || !tool.permission || !tool.commandId || tool.modeRequired === 'off') continue
    if (!modeAllowsTool(mode, tool.modeRequired) || !allowed(tool.pluginId, tool.permission)) continue
    if (tool.permission !== 'read' && mode !== 'write-approved') continue
    byName.set(tool.name, tool)
  }
  return byName
}

export function runToolScopeTests(): string[] {
  const failures: string[] = []
  if (toolRequiredMode('constructor') !== null) failures.push('unknown tool names must have no access level')
  const drift = auditToolScopeDrift()
  if (drift.length > 0) {
    failures.push(...drift.map((item) => `tool scope drift: ${item}`))
  }
  const schemas = Object.keys(MCP_TOOL_INPUT_SCHEMAS)
  if (schemas.length !== allMcpTools().length || schemas.some(name => !toolRequiredMode(name)))
    failures.push('tool names must match the generated operation contracts')
  const extension: McpToolContribution = { name: 'example', label: 'Example', pluginId: 'test',
    permission: 'read', modeRequired: 'read-only', commandId: 'test.read' }
  const allow = () => true
  if (!permittedPluginTools('read-only', [extension], allow).has('example') ||
      permittedPluginTools('off', [extension], allow).size ||
      permittedPluginTools('draft', [{ ...extension, permission: 'dangerous' }], allow).size ||
      permittedPluginTools('read-only', [{ ...extension, modeRequired: 'draft' }], allow).size ||
      permittedPluginTools('write-approved', [{ ...extension, name: 'mcp.search' }], allow).size ||
      permittedPluginTools('write-approved', [extension, extension], allow).size ||
      permittedPluginTools('write-approved', [extension], () => false).size)
    failures.push('plugin tools must have a unique, permitted registration')
  if (TOOL_SCOPES['mcp.search'] !== 'read-only') {
    failures.push('mcp.search should require read-only')
  }
  return failures
}
