#!/usr/bin/env node
import fs from 'node:fs'
import ts from 'typescript'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '../..')
const bridgeRoot = path.join(root, 'src/bridge')
const libPath = path.join(root, 'apps/desktop/src-tauri/src/lib.rs')
const failures = []

function walk(directory) {
  const files = []
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name)
    if (entry.isDirectory()) files.push(...walk(absolute))
    else if (/\.(?:ts|tsx)$/.test(entry.name)) files.push(absolute)
  }
  return files
}

const lib = fs.readFileSync(libPath, 'utf8')
const handler = lib.match(/generate_handler!\s*\[([\s\S]*?)\]\s*\)/)
if (!handler) throw new Error('apps/desktop/src-tauri/src/lib.rs has no tauri::generate_handler! list')
const registered = new Set(
  handler[1]
    .replace(/\/\/.*$/gm, '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => entry.split('::').at(-1))
    .filter((entry) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(entry)),
)

const invoked = new Map()
for (const file of walk(bridgeRoot)) {
  if (/\.test\.tsx?$/.test(file)) continue
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest)
  function record(argument) {
    if (ts.isConditionalExpression(argument)) {
      record(argument.whenTrue)
      record(argument.whenFalse)
    } else if (ts.isStringLiteralLike(argument)) {
      const command = argument.text
      if (!invoked.has(command)) invoked.set(command, [])
      invoked.get(command).push(path.relative(root, file).replaceAll(path.sep, '/'))
    }
  }
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) &&
        ['invoke', 'nativeInvoke'].includes(node.expression.text) && node.arguments.length) record(node.arguments[0])
    ts.forEachChild(node, visit)
  }
  visit(source)
}

// The desktop uses its own export job owner. The daemon RPC lifecycle
// remains available to headless clients without a competing desktop queue.
const daemonJobs = new Set(['daemon_export_start_note', 'daemon_export_job_status', 'daemon_export_cancel'])
for (const command of registered) {
  if (!invoked.has(command) && !daemonJobs.has(command)) failures.push('Native command lacks a desktop bridge: ' + command)
}

for (const [command, files] of invoked) {
  if (!registered.has(command)) {
    failures.push(`frontend bridge invokes unregistered Tauri command ${command} (${[...new Set(files)].join(', ')})`)
  }
}

if (failures.length) {
  console.error('Tauri command contract validation failed:')
  for (const failure of failures) console.error(`- ${failure}`)
  process.exit(1)
}

console.log(`Tauri command contracts OK: ${invoked.size} bridged commands resolve to ${registered.size} registered native handlers.`)
