#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'

import {
  normalizeReleaseArchitecture,
  normalizeReleasePlatform,
} from './signing-policy.mjs'
import { signingEvidenceFilename } from './signing-evidence.mjs'

const root = path.resolve(import.meta.dirname, '../..')

function readArgument(name, fallback) {
  const index = process.argv.indexOf(`--${name}`)
  if (index === -1) return fallback
  const value = process.argv[index + 1]
  if (!value || value.startsWith('--')) throw new Error(`missing value for --${name}`)
  return value
}

const platform = normalizeReleasePlatform(readArgument('platform', process.env.SCRIPTOR_PLATFORM))
const architecture = normalizeReleaseArchitecture(
  readArgument('architecture', process.env.SCRIPTOR_ARCHITECTURE),
)
const bundleRoot = path.resolve(readArgument('bundle-root', path.join(root, 'target/release/bundle')))
const outputDir = path.resolve(readArgument('output-dir', path.join(root, 'release-output')))
const version = fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim()
const descriptors = {
  windows: [
    { directory: 'msi', extension: '.msi', suffix: '' },
    { directory: 'nsis', extension: '.exe', suffix: '-setup' },
  ],
  macos: [{ directory: 'dmg', extension: '.dmg', suffix: '' }],
  linux: [
    { directory: 'deb', extension: '.deb', suffix: '' },
    { directory: 'appimage', extension: '.AppImage', suffix: '' },
  ],
}[platform]

if (!fs.existsSync(bundleRoot)) throw new Error(`bundle root does not exist: ${bundleRoot}`)
const staged = []
for (const descriptor of descriptors) {
  const directory = path.join(bundleRoot, descriptor.directory)
  if (!fs.existsSync(directory)) throw new Error(`missing ${platform} bundle directory: ${directory}`)
  // Tauri keeps linuxdeploy helpers under appimage/tools. Only direct
  // regular files are deliverables, even when a nested tool has the same suffix.
  const candidates = fs.readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith(descriptor.extension))
  if (candidates.length !== 1) {
    throw new Error(
      `expected exactly one ${descriptor.extension} in ${directory}, found ${candidates.length}`,
    )
  }
  const outputName = `scriptor-${version}-${platform}-${architecture}${descriptor.suffix}${descriptor.extension}`
  staged.push([path.join(directory, candidates[0].name), outputName])
}

const evidenceName = signingEvidenceFilename(platform, architecture)
const evidencePath = path.join(bundleRoot, evidenceName)
if (!fs.lstatSync(evidencePath, { throwIfNoEntry: false })?.isFile()) {
  throw new Error(`missing signing status evidence: ${evidencePath}`)
}
staged.push([evidencePath, evidenceName])

// Validate the full set before copying. A mistaken --output-dir must never
// recursively delete a checkout, previous release, or unrelated files.
fs.mkdirSync(outputDir, { recursive: true })
if (fs.lstatSync(outputDir).isSymbolicLink() || fs.readdirSync(outputDir).length) {
  throw new Error(`refusing linked or non-empty staging directory: ${outputDir}`)
}
for (const [source, name] of staged) {
  fs.copyFileSync(source, path.join(outputDir, name), fs.constants.COPYFILE_EXCL)
}

console.log(`Staged ${staged.length} release file(s) for ${platform}/${architecture}:`)
for (const [, name] of staged) console.log(`- ${name}`)
