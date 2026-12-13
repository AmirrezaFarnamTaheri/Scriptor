import { useState } from 'react'
import { writeClipboardText } from '../lib/clipboardText'

export function ExternalMcpSetup({ vault, enabled }: { vault: string; enabled: boolean }) {
  const [directory, setDirectory] = useState('')
  const [notice, setNotice] = useState('')
  const root = directory.trim().replace(/[\\/]+$/, '')
  const valid = /^(?:[a-z]:[\\/]|\/)/i.test(root)
  const config = JSON.stringify({ mcpServers: { scriptor: {
    command: 'node',
    args: ['--experimental-strip-types', root + '/packages/mcp/src/stdio-server.ts'],
    env: { SCRIPTOR_VAULT: vault, SCRIPTOR_MCP_MODE: 'read-only' },
  } } }, null, 2)
  return <details className="mcp-connection">
    <summary>Connect an external MCP client</summary>
    <p>Use a trusted client. It can read saved notes in <bdi>{vault}</bdi> and send their contents to its model. External access is read-only. Choose Off above to block new requests.</p>
    {!enabled ? <p>Agent access is off for this vault.</p> : <>
      <p>Install the Scriptor CLI on your PATH and use a source checkout with dependencies installed. Enter its directory, then merge this entry into your client’s MCP settings.</p>
      <label>Scriptor source directory
        <input dir="ltr" placeholder="/path/to/Scriptor" value={directory} onChange={event => {
          setDirectory(event.target.value)
          setNotice('')
        }} />
      </label>
      {directory && !valid && <p role="alert">Use an absolute directory path.</p>}
      {valid && <>
        <pre dir="ltr">{config}</pre>
        <button type="button" className="toolbar-button" onClick={() => void writeClipboardText(config).then(
          () => setNotice('Configuration copied.'),
          () => setNotice('Clipboard unavailable. Select and copy the configuration above.'),
        )}>Copy MCP configuration</button>
        {notice && <p role="status">{notice}</p>}
      </>}
    </>}
  </details>
}
