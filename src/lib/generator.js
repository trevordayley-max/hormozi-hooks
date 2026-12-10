// Offline hook generation: filter the seed library, shuffle, dedupe, take N.
// When fewer than N hooks match, fill with the nearest matches and say which filter was relaxed.

import { DIMENSIONS, activeDims, failedDims, matchesFilters } from './taxonomy.js'
import { createDeduper, hookKey } from './dedupe.js'

/** Small seeded random number generator so tests are repeatable. */
export function mulberry32(seed) {
  let a = seed >>> 0
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function shuffle(list, rng = Math.random) {
  const a = list.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export function filterHooks(hooks, filters) {
  return hooks.filter((h) => matchesFilters(h, filters))
}

export function countMatches(hooks, filters) {
  let n = 0
  for (const h of hooks) if (matchesFilters(h, filters)) n += 1
  return n
}

export function clampCount(value, min = 1, max = 50) {
  const n = Math.round(Number(value))
  if (!Number.isFinite(n)) return min
  return Math.min(max, Math.max(min, n))
}

// Later dimensions are relaxed first: tone is the cheapest thing to give up, persona the most expensive.
const RELAX_COST = Object.fromEntries(DIMENSIONS.map((d, i) => [d.key, DIMENSIONS.length - i]))

function relaxCost(failed) {
  return failed.reduce((sum, d) => sum + RELAX_COST[d.key], 0)
}

/**
 * Draw `count` hooks from the library.
 *
 * - exact matches come first, shuffled, with anything in `avoidKeys` (the previous draw) pushed to
 *   the back so Regenerate feels fresh whenever the pool is big enough
 * - if there are not enough, near matches follow: hooks that miss one filter, then two, and so on.
 *   Each carries `nearMatch.relaxed`, the dimension keys it does not satisfy
 * - duplicates and near duplicates (against each other and against `exclude`) are skipped
 */
export function generateOffline({ hooks, filters, count, rng = Math.random, avoidKeys, exclude = [] }) {
  const wanted = clampCount(count)
  const avoid = avoidKeys || new Set()
  const active = activeDims(filters)

  const exact = []
  const near = []
  for (const hook of hooks) {
    const failed = active.length ? failedDims(hook, filters) : []
    if (failed.length === 0) exact.push(hook)
    else near.push({ hook, failed })
  }

  const shuffledExact = shuffle(exact, rng)
  const fresh = shuffledExact.filter((h) => !avoid.has(hookKey(h)))
  const repeats = shuffledExact.filter((h) => avoid.has(hookKey(h)))
  const orderedExact = [...fresh, ...repeats]

  const deduper = createDeduper()
  for (const item of exclude) deduper.add(item)
  const picked = []
  let duplicatesRemoved = 0

  const take = (hook, nearMatch) => {
    if (picked.length >= wanted) return
    if (deduper.find(hook)) {
      duplicatesRemoved += 1
      return
    }
    deduper.add(hook)
    picked.push(nearMatch ? { ...hook, source: hook.source || 'library', nearMatch } : { ...hook, source: hook.source || 'library' })
  }

  for (const hook of orderedExact) {
    if (picked.length >= wanted) break
    take(hook, null)
  }
  const exactUsed = picked.length

  if (picked.length < wanted && near.length > 0) {
    const ranked = shuffle(near, rng)
      .map((entry) => ({ ...entry, cost: relaxCost(entry.failed), seen: avoid.has(hookKey(entry.hook)) ? 1 : 0 }))
      .sort((a, b) => a.failed.length - b.failed.length || a.cost - b.cost || a.seen - b.seen)
    for (const entry of ranked) {
      if (picked.length >= wanted) break
      take(entry.hook, { relaxed: entry.failed.map((d) => d.key) })
    }
  }

  return {
    hooks: picked,
    requested: wanted,
    exactAvailable: exact.length,
    exactUsed,
    nearUsed: picked.length - exactUsed,
    duplicatesRemoved,
    shortBy: Math.max(0, wanted - picked.length),
  }
}

/** Human label for a near match, for example "tone" or "format and tone". */
/** One string per filter selection, the same whatever order the chips were pressed in. */
export function filtersKey(filters) {
  return DIMENSIONS.map((dim) => [...(filters?.[dim.key] || [])].map(String).sort().join(',')).join('|')
}

/** True when the hooks on screen were drawn with other filters than the ones selected now. */
export function resultsAreStale(drawnWith, filters) {
  return typeof drawnWith === 'string' && drawnWith !== filtersKey(filters)
}

/** What a screen reader says for the quantity slider: "1 hook", "12 hooks". */
export function quantityText(count) {
  const n = clampCount(count)
  return `${n} ${n === 1 ? 'hook' : 'hooks'}`
}

export function describeRelaxed(relaxedKeys) {
  const names = DIMENSIONS.filter((d) => relaxedKeys.includes(d.key)).map((d) => d.label.toLowerCase())
  if (names.length <= 1) return names[0] || ''
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

export function sortHooks(hooks, mode) {
  if (mode === 'score') {
    return hooks
      .map((h, i) => ({ h, i }))
      .sort((a, b) => (Number(b.h.score) || 0) - (Number(a.h.score) || 0) || a.i - b.i)
      .map((x) => x.h)
  }
  if (mode === 'az') {
    return hooks.slice().sort((a, b) => a.text.localeCompare(b.text))
  }
  return hooks
}
