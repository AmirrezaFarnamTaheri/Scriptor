import { DEFAULT_VAULT_CONFIG } from '../lib/settingsDefaults'

/** Explicit browser-only fixture. It owns no real account or provider connection. */
export function createGoogleEcosystemHarness() {
  const active = sessionStorage.getItem('e2e:google-ecosystem') === '1'
  const folders = [{ id: 'shared-folder', name: 'Research shared folder' }, { id: 'archive-folder', name: 'Archive folder' }]
  const calendars = [
    { id: 'primary@example.com', summary: 'My writable calendar', accessRole: 'owner', primary: true, writable: true },
    { id: 'reader@example.com', summary: 'Shared read-only calendar', accessRole: 'reader', primary: false, writable: false },
    { id: 'busy@example.com', summary: 'Availability only', accessRole: 'freeBusyReader', primary: false, writable: false },
  ]
  const config = () => JSON.parse(sessionStorage.getItem('e2e:google-config') ?? JSON.stringify({
    ...DEFAULT_VAULT_CONFIG,
    calendar_sync: { ...DEFAULT_VAULT_CONFIG.calendar_sync, enabled: true, google_client_id: 'desktop.apps.googleusercontent.com', google_calendar_id: 'primary', google_task_list_id: '@default', google_drive_folder_id: 'shared-folder', google_drive_transport: 'drive_json', push_vault_tasks: sessionStorage.getItem('e2e:google-bulk') === '1' },
  })) as unknown
  return (cmd: string, payload: unknown): { handled: boolean; value?: unknown } => {
    if (!active) return { handled: false }
    const body = (payload ?? {}) as Record<string, unknown>
    const google = /^(google_calendar_|google_planner_|collaboration_|google_gmail_)/.test(cmd)
    const authorization = cmd === 'authorize_sensitive_operation' && /^(google_|keychain_delete)/.test(String(body.operation))
    const vault = ['vault_load_config', 'vault_save_config_cmd', 'vault_read_note', 'vault_save_note'].includes(cmd)
    if (!google && !authorization && !vault) return { handled: false }
    const calls = JSON.parse(sessionStorage.getItem('e2e:google-ecosystem-calls') ?? '[]') as unknown[]
    calls.push({ cmd, payload: body })
    sessionStorage.setItem('e2e:google-ecosystem-calls', JSON.stringify(calls))
    const reply = (value: unknown) => ({ handled: true, value })
    const requireAccount = (service: 'drive' | 'calendar') => {
      if (sessionStorage.getItem(`e2e:google-${service}-connected`) === '0') throw new Error(`GOOGLE_AUTH_REQUIRED: ${service} is not connected`)
    }
    const delayed = (value: unknown, kind: string) => sessionStorage.getItem(`e2e:google-delay-${kind}`) !== '1' ? reply(value)
      : reply(new Promise(resolve => window.setTimeout(() => { sessionStorage.setItem(`e2e:google-late-${kind}`, '1'); resolve(value) }, 1500)))
    if (authorization) {
      if (sessionStorage.getItem('e2e:google-cancel-operation') === body.operation) throw new Error('Authorization cancelled')
      return { handled: false }
    }
    if (cmd === 'vault_load_config') return reply(config())
    if (cmd === 'vault_save_config_cmd') {
      if (body.expectedVaultId !== 'screenshot-vault') throw new Error('Vault changed before saving Google setup')
      if (sessionStorage.getItem('e2e:google-config-save-error') === '1') throw new Error('Google setup could not be persisted')
      sessionStorage.setItem('e2e:google-config', JSON.stringify(body.config))
      return reply(null)
    }
    if (cmd === 'vault_save_note' && sessionStorage.getItem('e2e:google-stale-note') === '1') throw new Error('content hash mismatch: note changed since preview')
    if (cmd === 'vault_read_note' && sessionStorage.getItem('e2e:google-new-saved-copy') === '1') {
      return reply({ metadata: { vault_id: 'screenshot-vault', path: body.path, content_hash: 'newer' }, markdown: 'New private content' })
    }
    if (cmd === 'vault_save_note' || cmd === 'vault_read_note') return { handled: false }
    if (cmd === 'google_calendar_start_auth' && Array.isArray(body.workspaceTokens) && body.workspaceTokens.length === 2) {
      sessionStorage.setItem('e2e:workspace-grant', '1')
      for (const service of ['google-calendar', 'google-drive', 'gmail']) sessionStorage.setItem('e2e:' + service + '-connected', '1')
      if (sessionStorage.getItem('e2e:google-delay-grant')) {
        return reply(new Promise(resolve => window.addEventListener('e2e:finish-google-grant', () => resolve('workspace@example.com'), { once: true })))
      }
      return reply('workspace@example.com')
    }
    if (sessionStorage.getItem('e2e:workspace-grant') && ['google_calendar_get_authed_email', 'google_gmail_get_authed_email', 'collaboration_get_account'].includes(cmd)) return reply('workspace@example.com')
    if (cmd.startsWith('google_gmail_')) return { handled: false }
    if (cmd === 'collaboration_get_account') {
      if (sessionStorage.getItem('e2e:google-drive-auth-expired') === '1') throw new Error('GOOGLE_AUTH_REQUIRED: Google authorization expired. Reconnect the account.')
      return delayed(sessionStorage.getItem('e2e:google-drive-connected') === '0' ? null : sessionStorage.getItem('e2e:google-return-other-account') === '1' ? 'switched@example.com' : 'drive@example.com', 'account')
    }
    if (cmd === 'collaboration_connect') { sessionStorage.setItem('e2e:google-drive-connected', '1'); return reply(sessionStorage.getItem('e2e:google-return-other-account') === '1' ? 'switched@example.com' : 'drive@example.com') }
    if (cmd === 'collaboration_disconnect') { sessionStorage.setItem('e2e:google-drive-connected', '0'); return reply(null) }

    // Match the native 15-minute, 900-request budget for opted-in watches.
    if (cmd === 'collaboration_poll_start') {
      requireAccount('drive')
      if (body.expectedVaultId !== 'screenshot-vault') throw new Error('Vault changed before starting shared checks')
      if (body.fileId) {
        sessionStorage.setItem('e2e:docs-watch', String(body.fileId))
        return reply({ lease_id: 'docs-fixture-lease', expires_at: new Date(Date.now() + 900_000).toISOString(), remaining_requests: 900 })
      }
      sessionStorage.setItem('e2e:google-poll-lease', String(body.folderId))
      return reply({ lease_id: 'google-fixture-lease', expires_at: new Date(Date.now() + 900_000).toISOString(), remaining_requests: 900 })
    }
    if (cmd === 'collaboration_poll_read') {
      requireAccount('drive')
      if (body.leaseId === 'docs-fixture-lease') {
        const revision = sessionStorage.getItem('e2e:docs-revision')
        return delayed({
          documentId: sessionStorage.getItem('e2e:docs-watch'), title: 'Team draft', revisionId: revision, lastDriveEditor: 'Alex',
          tabs: [{ tabId: 't.1', title: 'Results', documentTab: { body: { content: [{ paragraph: { elements: [{ textRun: { content: 'Shared ending ' + revision } }] } }] } } }],
        }, 'watch')
      }
      if (body.expectedVaultId !== 'screenshot-vault' || sessionStorage.getItem('e2e:google-poll-lease') === null) throw new Error('Polling lease not active')
      // A stable historical listing: no newly created peer revisions and thus
      // no unrequested file saves or provider writes from this fixture.
      return reply({ files: [{ id: 'revision-1', name: 'Shared revision one' }] })
    }
    if (cmd === 'collaboration_poll_stop') {
      sessionStorage.removeItem(body.leaseId === 'docs-fixture-lease' ? 'e2e:docs-watch' : 'e2e:google-poll-lease')
      return reply(null)
    }
    if (cmd === 'collaboration_read' || cmd === 'collaboration_write') {
      requireAccount('drive')
      if (body.expectedVaultId !== 'screenshot-vault') throw new Error('Vault changed before a Drive transfer')
      const request = body.request as Record<string, unknown>
      if (request.kind === 'generate_revision_id') return reply({ id: 'drive-generated-id-1' })
      if (request.kind === 'list_folders') return delayed({ files: request.page_token ? [folders[0], folders[1]] : [folders[0]], ...(!request.page_token ? { nextPageToken: 'folders-2' } : {}) }, 'folders')
      if (request.kind === 'create_folder') {
        const created = { id: 'created-folder', name: String(request.name) }; folders.push(created); return reply(created)
      }
      if (request.kind === 'list_docs') return reply({ files: [{ id: 'shared-doc', name: 'Shared Google document' }] })
      if (request.kind === 'add_docs_text') {
        if (request.revision_id !== sessionStorage.getItem('e2e:docs-revision')) throw new Error('Google rejected this revision or text.')
        return reply({ documentId: request.file_id })
      }
      if (request.kind === 'read_docs' && sessionStorage.getItem('e2e:docs-revision')) return reply({
        title: 'Team draft', documentId: request.file_id, revisionId: sessionStorage.getItem('e2e:docs-revision'),
        tabs: [{ tabId: 't.1', title: 'Results', documentTab: { body: { content: [{ paragraph: { elements: [{ textRun: { content: 'Shared ending' } }] } }] } } }],
      })
      if (request.kind === 'read_docs') return delayed({ title: 'Shared Google document', body: { content: [{ paragraph: { elements: [{ textRun: { content: 'Remote translated text\n' } }] } }] } }, 'docs')
      if (request.kind === 'append_docs') return reply({ id: 'new-doc', name: String(request.title) })
      if (request.kind === 'list') {
        const loop = sessionStorage.getItem('e2e:google-revision-loop') === '1'
        return reply({ files: request.page_token ? [{ id: 'revision-1', name: 'Shared revision one' }, { id: 'revision-2', name: 'Shared revision two' }] : [{ id: 'revision-1', name: 'Shared revision one' }], ...(!request.page_token || loop ? { nextPageToken: 'revisions-2' } : {}) })
      }
      if (request.kind === 'read' || request.kind === 'read_docs_record') return reply({ schema: 'scriptor.collaboration.v1', id: 'event-1', document: 'Research Plan.md', peer_id: 'remote-peer', base_markdown: '# Base\n', markdown: '# Remote\n', created_at: '2026-10-09T00:00:00Z' })
      if (request.kind === 'append') return reply(null)
    }
    if (cmd === 'google_calendar_start_auth') { sessionStorage.setItem('e2e:google-calendar-connected', '1'); return reply('calendar@example.com') }
    if (cmd === 'google_calendar_disconnect') { sessionStorage.setItem('e2e:google-calendar-connected', '0'); return reply(null) }
    if (cmd.startsWith('google_calendar_') || cmd.startsWith('google_planner_')) {
      if (sessionStorage.getItem('e2e:google-calendar-auth-expired') === '1') throw new Error('GOOGLE_AUTH_REQUIRED: Google authorization expired. Reconnect the account.')
      requireAccount('calendar')
    }
    if (cmd === 'google_calendar_get_authed_email') return reply('calendar@example.com')
    if (cmd === 'google_calendar_list_calendars') return reply(calendars)
    if (cmd === 'google_calendar_list_task_lists') return reply([{ id: '@default', title: 'Default tasks' }, { id: 'research-tasks', title: 'Research task list' }])
    if (cmd === 'google_calendar_apply_task_sync' && sessionStorage.getItem('e2e:google-batch-uncertain')) return reply([])
    if (cmd === 'google_calendar_list_tasks') return reply(JSON.parse(sessionStorage.getItem('e2e:google-tasks') ?? '[]'))
    if (cmd === 'google_calendar_list_events') return reply([{ id: 'remote-event', etag: 'fixture-etag', summary: 'Remote meeting', description: null, start: '2026-10-09T09:00:00Z', end: '2026-10-09T10:00:00Z', allDay: false, location: null, meetingLink: null, calendarId: String(body.calendarId), status: 'confirmed', attendees: [], reminders: [], linkedNotePath: null }])
    if (cmd === 'google_planner_write_event' || cmd === 'google_planner_write_task') return reply({ id: (body.request as Record<string, unknown>).eventId ?? 'fixture-task', etag: 'updated-etag' })
    if (cmd === 'google_calendar_create_task') return reply({ id: 'created-task', title: body.title, notes: body.notes, due: body.due, status: 'needsAction', etag: 'task-etag', completed: null, subtasks: [], fromVault: true, sourcePath: null })
    return { handled: false }
  }
}
