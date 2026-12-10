// CSV export for hooks. Column order is fixed so exports from every tab line up.

import { toCsv } from './csv.js'
import { labelFor } from './taxonomy.js'

export const EXPORT_COLUMNS = ['hook', 'source', 'persona', 'angle', 'pain point', 'format', 'tone', 'product', 'score', 'needs proof', 'original quote', 'theme']

export function sourceLabel(hook) {
  if (hook.source === 'review') return hook.ai ? 'Review sourced (AI)' : 'Review sourced'
  if (hook.source === 'ai') return 'AI'
  return 'Library'
}

export function hookToRow(hook, index) {
  return [
    hook.text ?? '',
    sourceLabel(hook),
    (hook.personas || []).map((id) => labelFor(index, 'personas', id)).join('; '),
    labelFor(index, 'angles', hook.angle),
    labelFor(index, 'painPoints', hook.painPoint),
    labelFor(index, 'formats', hook.format),
    labelFor(index, 'tones', hook.tone),
    hook.product ?? '',
    typeof hook.score === 'number' ? hook.score : '',
    hook.needsProof ? 'yes' : 'no',
    hook.quote ?? '',
    hook.theme ?? '',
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
