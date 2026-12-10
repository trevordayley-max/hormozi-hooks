// CSV export for hooks. Column order is fixed so exports from every tab line up.

import { toCsv } from './csv.js'
import { labelFor } from './taxonomy.js'
import { reviewHookKind } from './reviews.js'

export const EXPORT_COLUMNS = ['hook', 'source', 'persona', 'angle', 'pain point', 'format', 'tone', 'product', 'score', 'needs proof', 'original quote', 'theme']

export function sourceLabel(hook) {
  if (hook.source === 'review') {
    // A line written from the reviews is not the customer's own words, and the export says so.
    const base = reviewHookKind(hook) === 'themeLine' ? 'Written from reviews' : 'Review sourced'
    return hook.ai ? `${base} (AI)` : base
  }
  if (hook.source === 'ai') return 'AI'
  return 'Library'
}

// A hook can come back out of storage with fields of the wrong type. Export only plain text.
const plain = (value) => (typeof value === 'string' ? value : typeof value === 'number' && Number.isFinite(value) ? String(value) : '')
const id = (value) => (typeof value === 'string' ? value : '')

export function hookToRow(hook, index) {
  const personas = Array.isArray(hook.personas) ? hook.personas : typeof hook.personas === 'string' ? [hook.personas] : []
  return [
    plain(hook.text),
    sourceLabel(hook),
    personas.filter((id) => typeof id === 'string').map((id) => labelFor(index, 'personas', id)).join('; '),
    labelFor(index, 'angles', id(hook.angle)),
    labelFor(index, 'painPoints', id(hook.painPoint)),
    labelFor(index, 'formats', id(hook.format)),
    labelFor(index, 'tones', id(hook.tone)),
    plain(hook.product),
    typeof hook.score === 'number' && Number.isFinite(hook.score) ? hook.score : '',
    hook.needsProof === true ? 'yes' : 'no',
    plain(hook.quote),
    plain(hook.theme),
  ]
}

/** CSV text for a list of hooks, header row included. Formula injection is guarded in toCsv. */
export function hooksToCsv(hooks, taxonomyIndex) {
  return toCsv([EXPORT_COLUMNS, ...hooks.map((h) => hookToRow(h, taxonomyIndex))])
}

export function exportFilename(prefix, now = new Date()) {
  const stamp = now.toISOString().slice(0, 10)
  return `magmod-hooks-${prefix}-${stamp}.csv`
}

/** Browser only: hand the CSV to the user as a download. The BOM makes Excel read it as UTF-8. */
export function downloadCsv(filename, csvText) {
  const blob = new Blob(['﻿', csvText], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
