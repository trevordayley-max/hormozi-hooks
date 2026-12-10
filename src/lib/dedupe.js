// Duplicate and near duplicate detection for hook text.

import { normalizeText, stem } from './text.js'

export const NEAR_DUPLICATE_THRESHOLD = 0.8
const MIN_TOKENS_FOR_NEAR = 4

/** Stable identity for a hook: case, punctuation and whitespace insensitive. */
export function hookKey(hookOrText) {
  const text = typeof hookOrText === 'string' ? hookOrText : hookOrText?.text
  return normalizeText(text)
}

export function tokenSet(text) {
  const normalized = normalizeText(text)
  return new Set(normalized ? normalized.split(' ').map(stem) : [])
}

/** Jaccard overlap between two token sets, 0 to 1. */
export function similarity(a, b) {
  if (a.size === 0 || b.size === 0) return 0
  const [small, large] = a.size <= b.size ? [a, b] : [b, a]
  let shared = 0
  for (const t of small) if (large.has(t)) shared += 1
  return shared / (a.size + b.size - shared)
}

function fingerprint(hookOrText) {
  const text = typeof hookOrText === 'string' ? hookOrText : hookOrText?.text
  return { key: normalizeText(text), tokens: tokenSet(text) }
}

function compare(a, b, threshold) {
  if (a.key === b.key) return a.key ? 'exact' : null
  if (a.tokens.size < MIN_TOKENS_FOR_NEAR || b.tokens.size < MIN_TOKENS_FOR_NEAR) return null
  // Cheap size check first: sets that differ a lot in size cannot reach the threshold.
  const min = Math.min(a.tokens.size, b.tokens.size)
  const max = Math.max(a.tokens.size, b.tokens.size)
  if (min / max < threshold) return null
  return similarity(a.tokens, b.tokens) >= threshold ? 'near' : null
}

/** 'exact', 'near' or null. */
export function duplicateKind(a, b, threshold = NEAR_DUPLICATE_THRESHOLD) {
  return compare(fingerprint(a), fingerprint(b), threshold)
}

export function isDuplicate(a, b, threshold = NEAR_DUPLICATE_THRESHOLD) {
  return duplicateKind(a, b, threshold) !== null
}

/**
 * A reusable matcher: add texts, then ask whether a new one duplicates anything seen so far.
 * Exact matches are O(1); near matches scan the seen list.
 */
export function createDeduper({ threshold = NEAR_DUPLICATE_THRESHOLD } = {}) {
  const exact = new Map()
  const seen = []
  return {
    find(hookOrText) {
      const fp = fingerprint(hookOrText)
      if (!fp.key) return { kind: 'empty', match: null }
      if (exact.has(fp.key)) return { kind: 'exact', match: exact.get(fp.key) }
      for (const other of seen) {
        if (compare(fp, other.fp, threshold) === 'near') return { kind: 'near', match: other.item }
      }
      return null
    },
    add(hookOrText) {
      const fp = fingerprint(hookOrText)
      if (!fp.key) return
      if (!exact.has(fp.key)) exact.set(fp.key, hookOrText)
      seen.push({ fp, item: hookOrText })
    },
    get size() {
      return seen.length
    },
  }
}

/**
 * Remove duplicates and near duplicates from `hooks`, also checking against `against`
 * (hooks that already exist elsewhere, for example the seed library or the current results).
 * The first occurrence wins. Returns the kept hooks plus a record of what was removed.
 */
export function dedupeHooks(hooks, { against = [], threshold = NEAR_DUPLICATE_THRESHOLD } = {}) {
  const deduper = createDeduper({ threshold })
  for (const item of against) deduper.add(item)
  const kept = []
  const removed = []
  for (const hook of hooks) {
    const hit = deduper.find(hook)
    if (hit) {
      removed.push({ hook, kind: hit.kind, duplicateOf: hit.match })
      continue
    }
    deduper.add(hook)
    kept.push(hook)
  }
  return { hooks: kept, removed }
}

/** All duplicate pairs inside one list. Used by the seed library validator. */
export function findDuplicatePairs(hooks, threshold = NEAR_DUPLICATE_THRESHOLD) {
  const prints = hooks.map(fingerprint)
  const pairs = []
  for (let i = 0; i < hooks.length; i++) {
    for (let j = i + 1; j < hooks.length; j++) {
      const kind = compare(prints[i], prints[j], threshold)
      if (kind) pairs.push({ a: hooks[i], b: hooks[j], kind })
    }
  }
  return pairs
}
