#!/usr/bin/env node
// Checks src/data/hooks.json against src/data/taxonomy.json.
//
//   node scripts/validate-hooks.mjs            errors fail, thin coverage only warns
//   node scripts/validate-hooks.mjs --strict   warnings fail too
//   node scripts/validate-hooks.mjs --quiet    skip the coverage tables
//
// Errors (exit 1): broken schema, unknown taxonomy ids, repeated ids, duplicate or near duplicate
// text, em or en dashes. Warnings: fewer than 300 hooks, empty coverage cells, very long hooks.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DIMENSIONS, normalizeTaxonomy, indexTaxonomy } from '../src/lib/taxonomy.js'
import { findDuplicatePairs } from '../src/lib/dedupe.js'
import { hasDash, wordCount } from '../src/lib/text.js'

const MIN_HOOKS = 300
const LONG_HOOK_WORDS = 20
const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')

/** Pure check so tests can call it with any data. Returns { errors, warnings, stats, coverage }. */
export function validateHooks(rawHooks, rawTaxonomy, { minHooks = MIN_HOOKS } = {}) {
  const errors = []
  const warnings = []
  const taxonomy = normalizeTaxonomy(rawTaxonomy)
  const index = indexTaxonomy(taxonomy)

  for (const dim of DIMENSIONS) {
    if (taxonomy[dim.key].length === 0) errors.push(`taxonomy.${dim.key} is missing or empty`)
    const rawList = Array.isArray(rawTaxonomy?.[dim.key]) ? rawTaxonomy[dim.key] : []
    if (rawList.length !== taxonomy[dim.key].length) errors.push(`taxonomy.${dim.key} has entries with a missing or repeated id`)
  }

  const hooks = Array.isArray(rawHooks) ? rawHooks : null
  if (!hooks) {
    errors.push('hooks.json must be a JSON array of hook objects')
    return { errors, warnings, stats: null, coverage: null, count: 0 }
  }

  const seenIds = new Map()
  const valid = []
  hooks.forEach((hook, i) => {
    const where = `hook #${i + 1}${hook && typeof hook.id === 'string' ? ` (${hook.id})` : ''}`
    const problems = []
    if (!hook || typeof hook !== 'object' || Array.isArray(hook)) {
      errors.push(`${where}: is not an object`)
      return
    }
    if (typeof hook.id !== 'string' || !hook.id.trim()) problems.push('id must be a non empty string')
    else if (seenIds.has(hook.id)) problems.push(`id repeats hook #${seenIds.get(hook.id) + 1}`)
    else seenIds.set(hook.id, i)

    if (typeof hook.text !== 'string' || !hook.text.trim()) problems.push('text must be a non empty string')
    else {
      if (hook.text !== hook.text.trim()) problems.push('text has leading or trailing spaces')
      if (hasDash(hook.text)) problems.push('text contains an em dash or en dash')
    }

    for (const dim of DIMENSIONS) {
      const value = hook[dim.hookField]
      if (dim.multi) {
        if (!Array.isArray(value) || value.length < 1 || value.length > 3) {
          problems.push(`${dim.hookField} must be an array of 1 to 3 ids`)
          continue
        }
        if (new Set(value).size !== value.length) problems.push(`${dim.hookField} repeats an id`)
        for (const id of value) if (!index[dim.key].has(id)) problems.push(`${dim.hookField} has unknown id "${id}"`)
      } else if (typeof value !== 'string' || !value) problems.push(`${dim.hookField} must be one id`)
      else if (!index[dim.key].has(value)) problems.push(`${dim.hookField} has unknown id "${value}"`)
    }

    if (typeof hook.product !== 'string') problems.push('product must be a string (use "" for none)')
    if (typeof hook.needsProof !== 'boolean') problems.push('needsProof must be true or false')
    if (typeof hook.score !== 'number' || !Number.isFinite(hook.score) || hook.score < 1 || hook.score > 10) problems.push('score must be a number from 1 to 10')

    if (problems.length) errors.push(`${where}: ${problems.join('; ')}`)
    else valid.push(hook)
  })

  const withText = hooks.filter((h) => h && typeof h.text === 'string' && h.text.trim())
  for (const pair of findDuplicatePairs(withText)) {
    const label = pair.kind === 'exact' ? 'duplicate text' : 'near duplicate text'
    errors.push(`${label}: ${pair.a.id ?? '?'} "${pair.a.text}" and ${pair.b.id ?? '?'} "${pair.b.text}"`)
  }

  const counts = withText.map((h) => wordCount(h.text)).sort((a, b) => a - b)
  const stats = counts.length
    ? {
        min: counts[0],
        median: counts[Math.floor(counts.length / 2)],
        mean: Math.round((counts.reduce((a, b) => a + b, 0) / counts.length) * 10) / 10,
        max: counts[counts.length - 1],
        under12: counts.filter((c) => c < 12).length,
        over20: counts.filter((c) => c > LONG_HOOK_WORDS).length,
      }
    : null
  if (stats?.over20) warnings.push(`${stats.over20} ${stats.over20 === 1 ? 'hook is' : 'hooks are'} longer than ${LONG_HOOK_WORDS} words`)
  if (hooks.length < minHooks) warnings.push(`only ${hooks.length} hooks, the target is ${minHooks} or more`)

  // Coverage is counted on valid hooks only, so a typo in an id cannot hide a gap.
  const perDim = {}
  for (const dim of DIMENSIONS) {
    perDim[dim.key] = new Map(taxonomy[dim.key].map((e) => [e.id, 0]))
    for (const hook of valid) {
      for (const id of dim.multi ? hook[dim.hookField] : [hook[dim.hookField]]) perDim[dim.key].set(id, perDim[dim.key].get(id) + 1)
    }
    const empty = [...perDim[dim.key]].filter(([, n]) => n === 0).map(([id]) => id)
    if (empty.length) warnings.push(`${dim.plural.toLowerCase()} with no hooks: ${empty.join(', ')}`)
  }
  const cross = (dimKey) => {
    const dim = DIMENSIONS.find((d) => d.key === dimKey)
    const cells = new Map()
    for (const persona of taxonomy.personas) for (const entry of taxonomy[dimKey]) cells.set(`${persona.id} x ${entry.id}`, 0)
    for (const hook of valid) for (const persona of hook.personas) cells.set(`${persona} x ${hook[dim.hookField]}`, cells.get(`${persona} x ${hook[dim.hookField]}`) + 1)
    return [...cells].filter(([, n]) => n === 0).map(([cell]) => cell)
  }
  const emptyCells = { angles: cross('angles'), formats: cross('formats') }
  for (const [dimKey, cells] of Object.entries(emptyCells)) {
    const total = taxonomy.personas.length * taxonomy[dimKey].length
    if (cells.length) warnings.push(`${cells.length} of ${total} persona x ${dimKey === 'angles' ? 'angle' : 'format'} cells have no hooks`)
  }

  return { errors, warnings, stats, coverage: { perDim, emptyCells }, count: hooks.length, taxonomy }
}

function table(title, map, index) {
  const rows = [...map].sort((a, b) => b[1] - a[1])
  const width = Math.max(...rows.map(([id]) => id.length), 4)
  const lines = rows.map(([id, n]) => `  ${id.padEnd(width)}  ${String(n).padStart(4)}  ${index.get(id)?.label ?? ''}`)
  return `${title}\n${lines.join('\n')}`
}

function main() {
  const args = new Set(process.argv.slice(2))
  const strict = args.has('--strict')
  const quiet = args.has('--quiet')
  const readJson = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'))

  let hooks
  let taxonomy
  try {
    hooks = readJson('src/data/hooks.json')
    taxonomy = readJson('src/data/taxonomy.json')
  } catch (error) {
    console.error(`Could not read the data files: ${error.message}`)
    process.exit(1)
  }

  const result = validateHooks(hooks, taxonomy)
  console.log(`\nMagMod Hook Lab: seed library check\n${'='.repeat(36)}`)
  console.log(`Hooks: ${result.count}`)
  if (result.stats) {
    const s = result.stats
    console.log(`Words per hook: min ${s.min}, median ${s.median}, mean ${s.mean}, max ${s.max}. Under 12 words: ${s.under12} of ${result.count}.`)
  }

  if (result.coverage && !quiet) {
    const index = indexTaxonomy(result.taxonomy)
    for (const dim of DIMENSIONS) {
      if (dim.key === 'painPoints') continue
      console.log(`\n${table(`${dim.plural} (hooks per ${dim.label.toLowerCase()})`, result.coverage.perDim[dim.key], index[dim.key])}`)
    }
    console.log(`\n${table('Pain points (hooks per pain point)', result.coverage.perDim.painPoints, index.painPoints)}`)
    for (const [dimKey, cells] of Object.entries(result.coverage.emptyCells)) {
      const name = dimKey === 'angles' ? 'angle' : 'format'
      if (cells.length === 0) console.log(`\nEvery persona x ${name} cell has at least one hook.`)
      else console.log(`\nEmpty persona x ${name} cells (${cells.length}):\n  ${cells.slice(0, 60).join('\n  ')}${cells.length > 60 ? `\n  ... and ${cells.length - 60} more` : ''}`)
    }
  }

  if (result.warnings.length) console.log(`\nWarnings (${result.warnings.length}):\n${result.warnings.map((w) => `  ! ${w}`).join('\n')}`)
  if (result.errors.length) console.log(`\nErrors (${result.errors.length}):\n${result.errors.map((e) => `  x ${e}`).join('\n')}`)

  const failed = result.errors.length > 0 || (strict && result.warnings.length > 0)
  console.log(`\n${failed ? 'FAILED' : 'OK'}: ${result.errors.length} errors, ${result.warnings.length} warnings${strict ? ' (strict mode: warnings fail)' : ''}.\n`)
  process.exit(failed ? 1 : 0)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
