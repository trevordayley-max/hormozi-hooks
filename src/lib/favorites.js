// Favorites: the shape that is stored, strict cleaning of whatever comes back out of storage, and
// the small list operations the app needs. Pure functions, safe under Node and the browser.

import { hookKey } from './dedupe.js'

const SOURCES = new Set(['library', 'ai', 'review'])
export const MAX_FAVORITES = 5000

/** A short stable hash of a string (cyrb53), as base 36 text. */
export function hashText(text) {
  const s = String(text ?? '')
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i)
    h1 = Math.imul(h1 ^ code, 2654435761)
    h2 = Math.imul(h2 ^ code, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

/**
 * The id of a favorite: a hash of the whole normalised text. Two hooks get the same id only when
 * the app already treats them as the same hook (same text after case and punctuation are ignored).
 */
export function favoriteId(hookOrText) {
  return `fav-${hashText(hookKey(hookOrText))}`
}

const text = (value) => (typeof value === 'string' ? value : '')
const idList = (value) => {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? [value] : []
  return [...new Set(list.filter((v) => typeof v === 'string' && v.trim() !== ''))].slice(0, 12)
}

/**
 * One stored favorite, with every field forced to the type the app renders. Returns null when the
 * entry is not usable (no text, or not an object at all). Unknown fields are dropped.
 */
export function sanitizeFavorite(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  if (typeof raw.text !== 'string') return null
  // The text is kept exactly as saved: review hooks quote customers word for word.
  const hookText = raw.text.trim()
  if (!hookText || !hookKey(hookText)) return null
  const score = typeof raw.score === 'number' && Number.isFinite(raw.score) && raw.score >= 0 && raw.score <= 10 ? raw.score : null
  return {
    id: favoriteId(hookText),
    text: hookText,
    source: SOURCES.has(raw.source) ? raw.source : 'library',
    ai: raw.ai === true,
    personas: idList(raw.personas),
    angle: text(raw.angle),
    painPoint: text(raw.painPoint),
    format: text(raw.format),
    tone: text(raw.tone),
    product: text(raw.product),
    needsProof: raw.needsProof === true,
    score,
    quote: text(raw.quote),
    theme: text(raw.theme),
    savedAt: typeof raw.savedAt === 'number' && Number.isFinite(raw.savedAt) ? raw.savedAt : 0,
  }
}

/**
 * Clean a stored list. Anything that is not a usable favorite is skipped, repeats are removed.
 * Returns { favorites, skipped } so the caller can say how many entries were unreadable.
 */
export function sanitizeFavorites(raw) {
  if (!Array.isArray(raw)) return { favorites: [], skipped: raw === null || raw === undefined ? 0 : 1 }
  const seen = new Set()
  const favorites = []
  let skipped = 0
  for (const entry of raw) {
    const clean = sanitizeFavorite(entry)
    if (!clean) {
      skipped += 1
      continue
    }
    const key = hookKey(clean)
    if (seen.has(key)) continue
    seen.add(key)
    favorites.push(clean)
    if (favorites.length >= MAX_FAVORITES) break
  }
  return { favorites, skipped }
}

/** The copy of a hook that goes into favorites. AI and review hooks exist nowhere else, so it is a full copy. */
export function favoriteSnapshot(hook, now = Date.now()) {
  return sanitizeFavorite({ ...hook, savedAt: now })
}

export function hasFavorite(favorites, hook) {
  const key = hookKey(hook)
  return favorites.some((h) => hookKey(h) === key)
}

/** The list with this hook in it, newest first. Adding a hook that is already saved changes nothing. */
export function addFavoriteTo(favorites, hook, now = Date.now()) {
  if (hasFavorite(favorites, hook)) return favorites
  const snapshot = favoriteSnapshot(hook, now)
  return snapshot ? [snapshot, ...favorites] : favorites
}

/** The list without this hook. */
export function removeFavoriteFrom(favorites, hook) {
  const key = hookKey(hook)
  return favorites.filter((h) => hookKey(h) !== key)
}

/**
 * Join two lists without losing anything: every hook from `mine` and every hook from `theirs`,
 * newest first, no repeats. Used when this tab holds favorites that never reached storage and
 * another tab has written its own list in the meantime.
 */
export function mergeFavorites(mine, theirs) {
  return sanitizeFavorites([...mine, ...theirs].sort((a, b) => (b?.savedAt || 0) - (a?.savedAt || 0))).favorites
}

export function sameFavorites(a, b) {
  if (a.length !== b.length) return false
  return a.every((hook, i) => hook.id === b[i].id)
}
