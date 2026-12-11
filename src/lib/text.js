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

// Every dash that is not the plain keyboard hyphen: hyphen and non breaking hyphen (U+2010, U+2011),
// figure dash (U+2012), en dash (U+2013), em dash (U+2014), horizontal bar (U+2015), minus sign
// (U+2212), hyphen bullet (U+2043), two and three em dashes (U+2E3A, U+2E3B) and the small and full
// width forms (U+FE58, U+FE63, U+FF0D).
const DASH_CLASS = '\\u2010-\\u2015\\u2212\\u2043\\u2E3A\\u2E3B\\uFE58\\uFE63\\uFF0D'
// Dashes that always break a sentence, even with no spaces around them.
const BREAK_CLASS = '\\u2014\\u2015\\u2E3A\\u2E3B\\uFE58'
const ANY_DASH = new RegExp(`[${DASH_CLASS}]|--`)

/** True when the text holds an em dash, an en dash, any of their look alikes, or a double hyphen. */
export function hasDash(text) {
  return ANY_DASH.test(String(text ?? ''))
}

/**
 * Replace every dash with plain punctuation. A dash used as a break (spaces around it, an em dash,
 * a double hyphen) becomes a comma and a space, so the words on either side are never glued
 * together. A dash between two numbers becomes "to". A dash inside a compound word becomes a plain
 * hyphen.
 */
export function stripDashes(text) {
  const breakDash = `(?:[${BREAK_CLASS}]|-{2,})`
  const anyDash = `(?:[${DASH_CLASS}]|-{2,})`
  return (
    String(text ?? '')
      // A leading dash is a bullet. Drop it.
      .replace(new RegExp(`^\\s*${anyDash}+\\s*`), '')
      // Em dashes, horizontal bars and double hyphens always break the sentence.
      .replace(new RegExp(`\\s*${breakDash}+\\s*`, 'g'), ', ')
      // 3 to 5, not 3-5 with an en dash, spaced or not.
      .replace(new RegExp(`(\\d)\\s*[${DASH_CLASS}]\\s*(?=\\d)`, 'g'), '$1 to ')
      // Any other dash with a space on either side is a break too, and so is a spaced single hyphen.
      // A minus sign straight in front of a digit is left for the last step.
      .replace(new RegExp(`\\s*[${DASH_CLASS}]+\\s+|\\s+[${DASH_CLASS}]+(?!\\d)`, 'g'), ', ')
      .replace(/\s+-\s+/g, ', ')
      // What is left sits inside a word or in front of a number: a plain hyphen does the job.
      .replace(new RegExp(`[${DASH_CLASS}]`, 'g'), '-')
      // Tidy the joins: no comma after other punctuation, none doubled, none left hanging.
      .replace(/([.!?:;,])\s*,\s*/g, '$1 ')
      .replace(/\s+,/g, ',')
      .replace(/,\s*([.!?:;])/g, '$1')
      .replace(/[,\s]+$/, '')
      .replace(/\s{2,}/g, ' ')
      .trim()
  )
}

export function capitalize(text) {
  const s = String(text ?? '')
  return s ? s[0].toUpperCase() + s.slice(1) : s
}

// Quotation mark pairs a writer can use to present words as somebody's speech.
const QUOTE_PAIRS = [
  ['"', '"'],
  ['“', '”'], // curly double
  ['„', '“'], // low double, German style
  ['„', '”'],
  ['«', '»'], // guillemets
  ['»', '«'], // guillemets, reversed style
  ['‹', '›'], // single guillemets
  ['「', '」'], // corner brackets
  ['＂', '＂'], // full width
]
const escapeForClass = (ch) => ch.replace(/[\\\]^-]/g, '\\$&')
const DOUBLE_SPAN = new RegExp(QUOTE_PAIRS.map(([open, close]) => `${escapeForClass(open)}([^${escapeForClass(open)}${escapeForClass(close)}]+)${escapeForClass(close)}`).join('|'), 'g')
// Single marks double as apostrophes, so an opening mark must not follow a letter and a closing
// mark must not be followed by one. An apostrophe inside a word ("don't") stays part of the span.
const SINGLE_SPAN = /(?<![\p{L}\p{N}])['‘‚‛`]((?:[^'‘’‚‛`]|['’](?=\p{L}))+?)['’`](?![\p{L}\p{N}])/gu
const ANY_QUOTE_MARK = /["“”„‟«»‹›「」＂]/

/**
 * Every stretch of text presented as a quotation: straight and curly double marks, single marks,
 * guillemets and their relatives. Returns [{ text, start, end, single }] where start and end cover
 * the marks themselves. Single mark spans of one word ('snap') are kept too: the caller decides.
 */
export function quotationSpans(text) {
  const source = String(text ?? '')
  const spans = []
  let match
  DOUBLE_SPAN.lastIndex = 0
  while ((match = DOUBLE_SPAN.exec(source)) !== null) {
    const inner = match.slice(1).find((group) => group !== undefined)
    spans.push({ text: inner, start: match.index, end: match.index + match[0].length, single: false })
  }
  SINGLE_SPAN.lastIndex = 0
  while ((match = SINGLE_SPAN.exec(source)) !== null) {
    const start = match.index
    const end = start + match[0].length
    // A single mark pair inside a double mark span is already covered by it.
    if (spans.some((span) => start >= span.start && end <= span.end)) continue
    spans.push({ text: match[1], start, end, single: true })
  }
  return spans.sort((a, b) => a.start - b.start)
}

/** True when a double quotation mark of any style is left outside the given spans (an unclosed quote). */
export function hasStrayQuoteMark(text, spans = quotationSpans(text)) {
  const source = String(text ?? '')
  let rest = ''
  let at = 0
  for (const span of spans) {
    rest += source.slice(at, span.start)
    at = span.end
  }
  rest += source.slice(at)
  return ANY_QUOTE_MARK.test(rest)
}
