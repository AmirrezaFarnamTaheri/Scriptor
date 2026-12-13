import { Suspense, useRef } from 'react'
import type { PluginManifest, PluginRuntimePolicy } from '@scriptor/core/contracts/plugin'
import type { PluginWorkspaceDefinition } from '@scriptor/plugin-api'

import type { TemplateDefinition } from '../../lib/knowledge/templates'
import type { AppTheme, AppearanceMode, ResolvedAppearance } from '../../hooks/useAppTheme'
import { ErrorBoundary } from '../ErrorBoundary'
import { PanelErrorFallback } from '../PanelErrorFallback'
import { ObsidianImportDialog, PanelFallback, PluginManagerCenter, TemplatePicker } from './lazyPanels'

interface CapabilityWorkflowOverlaysProps {
  templatePickerOpen: boolean
  obsidianImportOpen: boolean
  pluginManagerOpen: boolean
  pluginManagerScope: 'palettes' | 'plugins'
  templates: TemplateDefinition[]
  onCloseTemplatePicker: () => void
  onCloseObsidianImport: () => void
  onCreateBlankNote: () => void
  onCreateFromTemplate: (path: string) => void
  onObsidianImported: (notesImported: number) => void
  theme: AppTheme
  appearance: AppearanceMode
  resolvedAppearance: ResolvedAppearance
  onThemeChange: (theme: AppTheme) => void
  onClosePluginManager: () => void
  onOpenAgents: () => void
  onOpenPluginMarketplace: () => void
  registeredWorkspaces?: readonly PluginWorkspaceDefinition[]
  workspacePolicies?: Readonly<Record<string, PluginRuntimePolicy | null>>
  vaultId?: string | null
  safeMode?: boolean
  onOpenPluginWorkspace?: (view: PluginWorkspaceDefinition) => boolean | Promise<boolean>
  registeredPluginManifests?: readonly PluginManifest[]
  onSetPluginEnabled?: (id: string, enabled: boolean) => Promise<boolean>
}

export function CapabilityWorkflowOverlays(props: CapabilityWorkflowOverlaysProps) {
  // Outlive the conditional dialog; its native import can continue after close.
  // An overlay-owned non-reactive claim store survives dialog close/reopen.
  // The identity is initialized once; it is only mutated by native operation handlers.
  const importInFlightByVault = useRef<Set<string>>(new Set())
  return (
    <>
      {props.pluginManagerOpen ? (
        <ErrorBoundary
          name={props.pluginManagerScope === 'palettes' ? 'color-palettes' : 'built-in-modules'}
          fallback={
            <PanelErrorFallback
              title={props.pluginManagerScope === 'palettes' ? 'Color palettes' : 'Built-in modules'}
              onDismiss={props.onClosePluginManager}
            />
          }
        >
          <Suspense fallback={<PanelFallback />}>
            <PluginManagerCenter
              isOpen
              scope={props.pluginManagerScope}
              onClose={props.onClosePluginManager}
              currentTheme={props.theme}
              appearance={props.appearance}
              resolvedAppearance={props.resolvedAppearance}
              onThemeChange={props.onThemeChange}
              onOpenAgents={props.onOpenAgents}
              onOpenPluginMarketplace={props.onOpenPluginMarketplace}
              registeredWorkspaces={props.registeredWorkspaces}
              workspacePolicies={props.workspacePolicies}
              vaultId={props.vaultId}
              safeMode={props.safeMode}
              onOpenPluginWorkspace={props.onOpenPluginWorkspace}
              registeredPluginManifests={props.registeredPluginManifests}
              onSetPluginEnabled={props.onSetPluginEnabled}
            />
          </Suspense>
        </ErrorBoundary>
      ) : null}

      {props.templatePickerOpen ? (
        <ErrorBoundary name="template-picker" fallback={<PanelErrorFallback title="The template picker" onDismiss={props.onCloseTemplatePicker} />}>
          <Suspense fallback={<PanelFallback />}>
            <TemplatePicker
              templates={props.templates}
              onClose={props.onCloseTemplatePicker}
              onSelect={(template) => {
                props.onCloseTemplatePicker()
                if (template) props.onCreateFromTemplate(template.path)
                else props.onCreateBlankNote()
              }}
            />
          </Suspense>
        </ErrorBoundary>
      ) : null}

      {props.obsidianImportOpen ? (
        <ErrorBoundary name="obsidian-import" fallback={<PanelErrorFallback title="Obsidian import" onDismiss={props.onCloseObsidianImport} />}>
          <Suspense fallback={<PanelFallback />}>
            <ObsidianImportDialog
              key={props.vaultId ?? 'closed'}
              vaultId={props.vaultId ?? null}
              importInFlightByVault={importInFlightByVault}
              onClose={props.onCloseObsidianImport}
              onImported={(result) => props.onObsidianImported(result.notesImported)}
            />
          </Suspense>
        </ErrorBoundary>
      ) : null}
    </>
  )
}
