#!/usr/bin/env node
// One command start: installs dependencies if they are missing, then starts the dev server.
// Usage: npm start            (or: node scripts/start.mjs)
//        npm start -- --port 4000

import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { NODE_RANGE, NODE_RANGE_WORDS, installCommand, nodeVersionOk } from './node-version.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')

if (!nodeVersionOk(process.versions.node)) {
  console.error(`MagMod Hook Lab needs ${NODE_RANGE_WORDS} (${NODE_RANGE}). You have ${process.versions.node}.`)
  process.exit(1)
}

if (!fs.existsSync(viteBin) || !fs.existsSync(path.join(root, 'node_modules', 'react'))) {
  // With a lockfile, "npm ci" installs exactly what it lists and never rewrites it.
  const command = installCommand(fs.existsSync(path.join(root, 'package-lock.json')))
  console.log('First run: installing dependencies (this takes a minute)...')
  const install = spawnSync(npm, [command, '--no-audit', '--no-fund'], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' })
  if (install.status !== 0) {
    console.error(`npm ${command} failed. Fix the error above and run npm start again.`)
    process.exit(install.status ?? 1)
  }
}

console.log('Starting MagMod Hook Lab. The address appears below. Press Ctrl+C to stop.')
const server = spawn(process.execPath, [viteBin, ...process.argv.slice(2)], { cwd: root, stdio: 'inherit' })
server.on('exit', (code) => process.exit(code ?? 0))
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal))
