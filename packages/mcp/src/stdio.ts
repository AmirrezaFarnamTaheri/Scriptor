import type { McpMode } from '@scriptor/core/contracts/mcp'

import { McpRuntime, type McpVaultContext } from './runtime.ts'
import { handleMcpRequest, jsonRpcParseError, type McpServerRequest } from './server.ts'

export interface NodeLikeProcess {
  stdout: { write(chunk: string): void }
  stdin: AsyncIterable<Uint8Array | string>
}

/**
 * Maximum length of a single newline-delimited JSON-RPC message. A peer that
 * streams bytes without a newline would otherwise grow the buffer without
 * bound; past this limit the line is rejected with a parse error and the rest
 * of the line is discarded (never silently truncated into a partial message).
 */
export const MAX_LINE_LENGTH = 4 * 1024 * 1024

function nodeProcess(): NodeLikeProcess | null {
  return (globalThis as { process?: NodeLikeProcess }).process ?? null
}

export interface StdioMcpOptions {
  mode?: McpMode
  context?: McpVaultContext | null
  /** Re-read the desktop grant before each data-bearing request. */
  canRead?: () => Promise<boolean>
  /** Injectable stdin/stdout pair; defaults to the host Node.js process. */
  io?: NodeLikeProcess
}

export async function runMcpStdioServer(options: StdioMcpOptions = {}): Promise<void> {
  const proc = options.io ?? nodeProcess()
  if (!proc) {
    throw new Error('MCP stdio server requires a Node.js process')
  }

  const runtime = new McpRuntime(options.mode ?? 'read-only', options.context ?? null)
  const encoder = new TextEncoder()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const buffer = new Uint8Array(MAX_LINE_LENGTH)
  let used = 0
  let discarding = false
  const finish = async () => {
    let line: string
    try { line = decoder.decode(buffer.subarray(0, used)).trim() }
    catch { writeResponse(proc, jsonRpcParseError('Invalid UTF-8')); return }
    if (line) await handleLine(proc, runtime, line, options.canRead)
  }
  for await (const chunk of proc.stdin) {
    const bytes = typeof chunk === 'string' ? encoder.encode(chunk) : chunk
    let start = 0
    while (start < bytes.length) {
      const newline = bytes.indexOf(10, start)
      const end = newline < 0 ? bytes.length : newline
      const length = end - start
      if (!discarding && used + length > MAX_LINE_LENGTH) {
        writeResponse(proc, jsonRpcParseError('JSON-RPC frame too large', { maxLineLength: MAX_LINE_LENGTH }))
        discarding = true
      }
      if (!discarding) {
        buffer.set(bytes.subarray(start, end), used)
        used += length
      }
      if (newline < 0) break
      if (!discarding && used) await finish()
      used = 0
      discarding = false
      start = end + 1
    }
  }
  if (!discarding && used) await finish()
}

async function handleLine(
  proc: NodeLikeProcess,
  runtime: McpRuntime,
  line: string,
  canRead?: () => Promise<boolean>,
): Promise<void> {
  let request: McpServerRequest
  try {
    request = JSON.parse(line) as McpServerRequest
  } catch {
    writeResponse(proc, jsonRpcParseError('Invalid JSON-RPC line'))
    return
  }

  if (request === null || typeof request !== 'object' || Array.isArray(request)) {
    writeResponse(proc, jsonRpcParseError('JSON-RPC message must be an object'))
    return
  }

  if (canRead && request.id != null && request.method !== 'initialize' && request.method !== 'ping') {
    if (typeof request.method === 'string' && request.method.startsWith('scriptor/drafts/')) {
      writeResponse(proc, { jsonrpc: '2.0', id: request.id, error: { code: -32601, message: 'Method not found' } })
      return
    }
    const allowed = await canRead().catch(() => false)
    runtime.setMode(allowed ? 'read-only' : 'off')
  }
  const response = await handleMcpRequest(runtime, request)
  // `null` means the message was a notification: JSON-RPC forbids a reply.
  if (response) {
    writeResponse(proc, response)
  }
}

function writeResponse(proc: NodeLikeProcess, payload: unknown): void {
  proc.stdout.write(`${JSON.stringify(payload)}\n`)
}
