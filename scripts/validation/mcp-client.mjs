// Exercise the real stdio process against the same CLI built for daemon smoke.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

export async function checkExternalMcp(cli, env) {
  const scratch = mkdtempSync(join(tmpdir(), 'scriptor-mcp-'))
  const vault = join(scratch, 'English and فارسی')
  mkdirSync(join(vault, '.scriptor'), { recursive: true })
  const markdown = '# Sample\n\nسلام \u{1F4DD}\n'
  writeFileSync(join(vault, 'Sample.md'), markdown)
  const child = spawn(process.execPath, ['--experimental-strip-types', 'packages/mcp/src/stdio-server.ts'], {
    env: { ...env, SCRIPTOR_CLI: cli, SCRIPTOR_VAULT: vault, SCRIPTOR_USER_DATA_DIR: join(scratch, 'user'), SCRIPTOR_MCP_MODE: 'read-only' },
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })[Symbol.asyncIterator]()
  const timeout = setTimeout(() => child.kill(), 60_000)
  const closed = once(child, 'close')
  let sequence = 0
  async function request(method, params) {
    const id = ++sequence
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    const reply = JSON.parse((await lines.next()).value)
    assert.equal(reply.id, id)
    assert.equal(reply.jsonrpc, '2.0')
    return reply
  }
  try {
    const ready = await request('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'smoke', version: '1' } })
    assert.equal(ready.result.protocolVersion, '2025-11-25')
    child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
    const { tools } = (await request('tools/list')).result
    assert(tools.some(tool => tool.name === 'mcp.readNote' && tool.inputSchema.type === 'object'))
    assert(!tools.some(tool => ['mcp.createNote', 'mcp.listTasks'].includes(tool.name)))
    const read = { name: 'mcp.readNote', arguments: { path: 'Sample.md' } }
    const result = await request('tools/call', read)
    assert.equal(JSON.parse(result.result.content[0].text).markdown, markdown)
    const search = await request('tools/call', { name: 'mcp.search', arguments: { query: 'Sample' } })
    assert(Array.isArray(JSON.parse(search.result.content[0].text)))
    writeFileSync(join(vault, '.scriptor', 'plugins.json'), JSON.stringify({ schemaVersion: 1, disabledPlugins: ['scriptor.mcp'] }))
    assert.deepEqual((await request('tools/list')).result.tools, [])
    assert((await request('tools/call', read)).error)
    child.stdin.end()
    assert.equal((await closed)[0], 0)
    console.log('MCP client verified discovery, search, Unicode note reads and live revocation.')
  } finally {
    clearTimeout(timeout)
    if (child.exitCode === null) child.kill()
    await closed
    rmSync(scratch, { recursive: true, force: true })
  }
}
