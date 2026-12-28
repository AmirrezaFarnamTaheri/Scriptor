import { memo } from 'react'
import type { AiProviderId } from '../hooks/useAiProvider'
import { useI18n } from '../lib/i18n'

import type { VaultConfig } from '../types/vault'

interface AiProviderSettingsProps {
  grammarEndpoint?: string
  agentAccess: string
  vaultConfig?: VaultConfig
  provider: AiProviderId
  endpoint: string
  model: string
  hasApiKey: boolean
  busy: boolean
  lastError: string | null
  httpWarning?: string | null
  onProviderChange: (provider: AiProviderId) => void
  onEndpointChange: (endpoint: string) => void
  onModelChange: (model: string) => void
  onSaveApiKey: (secret: string) => void
  onClearApiKey: () => void
}

export const AiProviderSettings = memo(function AiProviderSettings({
  grammarEndpoint,
  agentAccess,
  vaultConfig,
  provider,
  endpoint,
  model,
  hasApiKey,
  busy,
  lastError,
  httpWarning,
  onProviderChange,
  onEndpointChange,
  onModelChange,
  onSaveApiKey,
  onClearApiKey,
}: AiProviderSettingsProps) {
  const { t } = useI18n()
  const semantic = vaultConfig?.semantic?.provider
  const off = t('aiSettings.off')
  const unavailable = t('aiSettings.noVault')
  let grammar = off
  if (grammarEndpoint) {
    try { grammar = new URL(grammarEndpoint).origin } catch { grammar = unavailable }
  }
  let destination = ''
  try {
    const url = new URL(endpoint)
    if (url.protocol === 'https:' || url.protocol === 'http:') destination = url.origin
  } catch { /* The endpoint may be incomplete while editing. */ }
  return (
    <section className="settings-section" data-help-topic="ai">
      <h3>{t('aiSettings.title')}</h3>
      <p className="health-subtitle">
        {t('aiSettings.description')}
      </p>
      <details className="ai-access">
        <summary>{t('aiSettings.privacy')}</summary>
        <dl>
          <dt>{t('aiSettings.draft')}</dt>
          <dd>{provider === 'off' ? off : <>{t('aiSettings.note')} <bdi>{destination || t('aiSettings.endpoint')}</bdi></>}</dd>
          <dt>{t('aiSettings.semantic')}</dt>
          <dd>{!vaultConfig ? unavailable : !semantic || semantic === 'none' ? off : semantic === 'ollama' ? 'Ollama' : 'OpenAI'}</dd>
          <dt>LanguageTool</dt><dd><bdi>{grammar}</bdi></dd>
          <dt>MCP</dt>
          <dd>{vaultConfig ? agentAccess : unavailable}</dd>
        </dl>
        <details><summary>{t('aiSettings.permissions')}</summary><p>{t('aiSettings.otherAccess')}</p></details>
      </details>
      <label className="settings-field">
        <span>{t('aiSettings.provider')}</span>
        <select value={provider} onChange={(event) => onProviderChange(event.target.value as AiProviderId)}>
          <option value="off">{t('aiSettings.off')}</option>
          <option value="openai-compatible">{t('aiSettings.openaiCompatible')}</option>
        </select>
      </label>
      <label className="settings-field">
        <span>{t('aiSettings.endpoint')}</span>
        <input
          type="url"
          value={endpoint}
          disabled={provider === 'off'}
          onChange={(event) => onEndpointChange(event.target.value)}
        />
      </label>
      <label className="settings-field">
        <span>{t('aiSettings.model')}</span>
        <input
          type="text"
          dir="ltr"
          value={model}
          maxLength={128}
          spellCheck={false}
          disabled={provider === 'off'}
          onChange={(event) => onModelChange(event.target.value)}
        />
      </label>
      <label className="settings-field">
        <span>{t('aiSettings.apiKey')}</span>
        <input
          type="password"
          placeholder={hasApiKey ? t('aiSettings.keyStored') : t('aiSettings.pasteKey')}
          disabled={provider === 'off' || busy}
          onBlur={(event) => {
            const secret = event.target.value.trim()
            if (secret) {
              onSaveApiKey(secret)
              event.target.value = ''
            }
          }}
        />
      </label>
      <div className="rename-actions">
        <button type="button" className="toolbar-button" disabled={!hasApiKey || busy} onClick={onClearApiKey}>
          {t('aiSettings.clearCredential')}
        </button>
      </div>
      {lastError ? <p className="preview-error">{lastError}</p> : null}
      {httpWarning ? <p className="settings-status warn" role="alert">{httpWarning}</p> : null}
    </section>
  )
})

