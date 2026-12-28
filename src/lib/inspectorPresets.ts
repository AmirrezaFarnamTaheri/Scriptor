export type InspectorPreset = 'balanced' | 'research' | 'publishing' | 'cleanup'

export type InspectorWidget = 'outline' | 'health' | 'quality' | 'links' | 'backlinks' | 'citations' | 'publish' | 'formats'

export interface InspectorPresetConfig {
  id: InspectorPreset
  widgets: InspectorWidget[]
}

// DOM order is also the keyboard and screen-reader order.
export const INSPECTOR_PRESETS: InspectorPresetConfig[] = [
  { id: 'balanced', widgets: ['outline', 'health', 'quality', 'formats'] },
  { id: 'research', widgets: ['citations', 'links', 'backlinks', 'outline', 'health', 'formats'] },
  { id: 'publishing', widgets: ['publish', 'quality', 'citations', 'outline', 'health', 'formats'] },
  { id: 'cleanup', widgets: ['health', 'links', 'backlinks', 'formats'] },
]

export function readInspectorPreset(): InspectorPreset {
  try {
    const raw = window.localStorage.getItem('scriptor:inspector-preset')
    if (raw === 'balanced' || raw === 'research' || raw === 'publishing' || raw === 'cleanup') {
      return raw
    }
  } catch {
    // ignore
  }
  return 'balanced'
}

export function writeInspectorPreset(preset: InspectorPreset) {
  try {
    window.localStorage.setItem('scriptor:inspector-preset', preset)
  } catch {
    // ignore
  }
}
