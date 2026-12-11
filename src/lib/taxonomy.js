// Taxonomy helpers. Nothing in here knows a specific persona, angle, format, tone or pain point id.
// Everything is driven by whatever src/data/taxonomy.json contains at build time.

import { tokenize, stem } from './text.js'

// Only the smallest words are ignored here: taxonomy labels are short, so words like "before" matter.
const LABEL_NOISE = new Set(['a', 'an', 'the', 'of', 'on', 'in', 'to', 'and', 'or', 'is', 'are', 'for', 'with', 'too', 'at', 'by', 'it', 'its'])

/** The five filter dimensions. `key` is the taxonomy list name, `hookField` the field on a hook. */
export const DIMENSIONS = [
  { key: 'personas', hookField: 'personas', multi: true, label: 'Persona', plural: 'Personas' },
  { key: 'angles', hookField: 'angle', multi: false, label: 'Angle', plural: 'Angles' },
  { key: 'painPoints', hookField: 'painPoint', multi: false, label: 'Pain point', plural: 'Pain points' },
  { key: 'formats', hookField: 'format', multi: false, label: 'Format', plural: 'Formats' },
  { key: 'tones', hookField: 'tone', multi: false, label: 'Tone', plural: 'Tones' },
]

export const DIMENSION_KEYS = DIMENSIONS.map((d) => d.key)

export function getDimension(key) {
  return DIMENSIONS.find((d) => d.key === key)
}

export function emptyFilters() {
  return Object.fromEntries(DIMENSIONS.map((d) => [d.key, []]))
}

/** Make sure every dimension is an array of { id, label, description } so the UI never crashes on odd data. */
export function normalizeTaxonomy(raw) {
  const out = {}
  for (const dim of DIMENSIONS) {
    const list = Array.isArray(raw?.[dim.key]) ? raw[dim.key] : []
    const seen = new Set()
    out[dim.key] = []
    for (const entry of list) {
      if (!entry || typeof entry.id !== 'string' || !entry.id || seen.has(entry.id)) continue
      seen.add(entry.id)
      out[dim.key].push({
        ...entry,
        id: entry.id,
        label: typeof entry.label === 'string' && entry.label ? entry.label : entry.id,
        description: typeof entry.description === 'string' ? entry.description : '',
      })
    }
  }
  return out
}

export function indexTaxonomy(taxonomy) {
  const index = {}
  for (const dim of DIMENSIONS) {
    index[dim.key] = new Map((taxonomy[dim.key] || []).map((e) => [e.id, e]))
  }
  return index
}

export function labelFor(index, dimKey, id) {
  if (!id) return ''
  return index?.[dimKey]?.get(id)?.label ?? id
}

/** The ids a hook carries for a dimension, always as an array. */
export function hookValues(hook, dim) {
  const value = hook?.[dim.hookField]
  if (Array.isArray(value)) return value.filter(Boolean)
  return value ? [value] : []
}

export function matchesDim(hook, dim, selected) {
  if (!selected || selected.length === 0) return true
  const values = hookValues(hook, dim)
  return values.some((v) => selected.includes(v))
}

/** Dimensions that currently have at least one selection. */
export function activeDims(filters) {
  return DIMENSIONS.filter((d) => (filters?.[d.key]?.length ?? 0) > 0)
}

export function countActive(filters) {
  return DIMENSIONS.reduce((n, d) => n + (filters?.[d.key]?.length ?? 0), 0)
}

/** Dimensions (among the active ones) that a hook fails. Empty array means exact match. */
export function failedDims(hook, filters) {
  return activeDims(filters).filter((d) => !matchesDim(hook, d, filters[d.key]))
}

export function matchesFilters(hook, filters) {
  return failedDims(hook, filters).length === 0
}

/** Drop selections that no longer exist in the taxonomy. */
export function pruneFilters(filters, taxonomy) {
  const out = emptyFilters()
  for (const dim of DIMENSIONS) {
    const valid = new Set((taxonomy[dim.key] || []).map((e) => e.id))
    out[dim.key] = (filters?.[dim.key] || []).filter((id) => valid.has(id))
  }
  return out
}

export function toggleFilter(filters, dimKey, id) {
  const current = filters[dimKey] || []
  const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id]
  return { ...filters, [dimKey]: next }
}

/** Words that describe a taxonomy entry, used to link free text concepts to whatever ids exist. */
export function entryTokens(entry, { includeDescription = false } = {}) {
  const parts = [entry.id, entry.label]
  if (Array.isArray(entry.keywords)) parts.push(entry.keywords.join(' '))
  if (includeDescription) parts.push(entry.description || '')
  return tokenize(parts.join(' '))
    .filter((t) => !LABEL_NOISE.has(t) && t.length > 1)
    .map(stem)
}

/**
 * Find the taxonomy entry that best matches a list of hint words (for example ["testimonial"]).
 * Returns '' when nothing matches, so callers degrade gracefully when the taxonomy changes.
 */
export function findEntryByHints(entries, hints) {
  const wanted = new Set(hints.map((h) => stem(h.toLowerCase())))
  let best = ''
  let bestScore = 0
  for (const entry of entries || []) {
    const tokens = new Set(entryTokens(entry))
    let score = 0
    for (const t of tokens) if (wanted.has(t)) score += 1
    // Prefer the entry where the hints cover most of its own name.
    const weighted = score > 0 ? score + score / (tokens.size || 1) : 0
    if (weighted > bestScore) {
      bestScore = weighted
      best = entry.id
    }
  }
  return best
}
