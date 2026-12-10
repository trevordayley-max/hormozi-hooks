// Shared text helpers. Pure functions, safe under Node and the browser.

export const STOPWORDS = new Set(
  (
    'a an and are as at be been but by can could did do does for from had has have he her his i if in into is it its ' +
    'just me my of on or our she so than that the their them then there these they this to too was we were what when ' +
    'which who will with would you your yours am im ive not no nor very really also about after all any because before ' +
    'being both each few more most other some such only own same up down out over under again once here why how get got ' +
    'one two much many lot lots thing things use used using make made makes still even ever now'
  ).split(' '),
)

/** Lowercase, strip accents and punctuation, collapse whitespace. */
export function normalizeText(text) {
  return String(text ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[‘’‚′']/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

export function tokenize(text) {
  const normalized = normalizeText(text)
  return normalized ? normalized.split(' ') : []
}

/** Very light stemmer so "gels" and "gel" or "softboxes" and "softbox" compare equal. */
export function stem(token) {
  if (token.length > 4 && token.endsWith('es') && /(x|ch|sh|ss)es$/.test(token)) return token.slice(0, -2)
  if (token.length > 3 && token.endsWith('s') && !token.endsWith('ss')) return token.slice(0, -1)
  return token
}

export function wordCount(text) {
  const words = String(text ?? '')
    .trim()
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w))
  return words.length
}

export function hasDash(text) {
  return /[–—]/.test(String(text ?? ''))
}

/** Replace em and en dashes with plain punctuation. */
export function stripDashes(text) {
  return String(text ?? '')
    .replace(/\s*—\s*/g, ', ')
    .replace(/\s*–\s*/g, '-')
    .replace(/,\s*,/g, ',')
    .trim()
}

export function capitalize(text) {
  const s = String(text ?? '')
  return s ? s[0].toUpperCase() + s.slice(1) : s
}
