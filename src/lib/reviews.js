// Review ingestion: column detection, mining, theme clustering and offline hook building.
// Pure functions only. Runs under Node for tests and in the browser for the app.

import { normalizeText, tokenize, stem, STOPWORDS, wordCount, hasDash, capitalize } from './text.js'
import { entryTokens, findEntryByHints } from './taxonomy.js'
import { createDeduper, dedupeHooks } from './dedupe.js'
import { PRODUCT_NAMES } from './brandContext.js'
import {
  POSITIVE_WORDS,
  NEGATIVE_WORDS,
  NEGATIONS,
  FIRST_PERSON,
  CONCRETE_WORDS,
  CHANGE_PHRASES,
  EMOTION_PHRASES,
  INTENSIFIERS,
  GENERIC_WORDS,
  CONCEPTS,
  PERSONA_SIGNALS,
  OLD_WAY_PATTERN,
  THING_WORDS,
  CLICHE_PATTERN,
  NUMBER_WORD_PATTERN,
  UNIT_PATTERN,
  DANGLING_ENDS,
  NOT_NEGATIVE_PHRASES,
  OWN_FEAR_PATTERN,
  PEOPLE_WORDS,
  REACTION_PATTERN,
  PAYOFF_PATTERN,
  EVERYDAY_COMPARISON_PATTERN,
  PICTURE_PATTERN,
} from './reviewLexicon.js'
import { assertsNeverClaim } from './claims.js'

/* ────────────────────────────── column detection ────────────────────────────── */

const TEXT_HINTS = ['review', 'body', 'text', 'comment', 'comments', 'content', 'feedback', 'testimonial', 'opinion', 'message', 'description', 'experience', 'thoughts', 'verbatim', 'response', 'answer', 'notes']
const TEXT_PENALTIES = ['id', 'date', 'time', 'title', 'name', 'author', 'email', 'url', 'link', 'rating', 'star', 'stars', 'score', 'vote', 'votes', 'helpful', 'verified', 'product', 'sku', 'count', 'status', 'country', 'source', 'headline', 'subject', 'reviewer', 'user', 'order', 'price']
const RATING_HINTS = ['rating', 'ratings', 'star', 'stars', 'score', 'rate', 'grade']
const RATING_PENALTIES = ['id', 'vote', 'votes', 'helpful', 'count', 'qty', 'quantity', 'year', 'age', 'order', 'price', 'row', 'number', 'index']
const PRODUCT_HINTS = ['product', 'item', 'sku', 'model', 'variant', 'kit', 'productname']
const PRODUCT_PENALTIES = ['id', 'review', 'rating', 'price', 'url', 'link', 'date']

const MAX_PROFILE_ROWS = 600

function headerTokens(header) {
  return tokenize(String(header).replace(/([a-z])([A-Z])/g, '$1 $2'))
}

function countHits(tokens, list) {
  let n = 0
  for (const t of tokens) if (list.includes(t)) n += 1
  return n
}

/** Turn "5", "4.5", "5 stars", "4/5", "8/10" or a row of stars into a number on a 1 to 5 scale. */
export function parseRating(value) {
  const s = String(value ?? '').trim()
  if (!s) return null
  const stars = (s.match(/[★⭐]/g) || []).length
  if (stars > 0 && stars <= 5 && !/\d/.test(s)) return stars
  const fraction = s.match(/^(\d+(?:[.,]\d+)?)\s*(?:\/|out of|of)\s*(\d+)/i)
  if (fraction) {
    const value1 = parseFloat(fraction[1].replace(',', '.'))
    const outOf = parseFloat(fraction[2])
    if (outOf > 0 && value1 <= outOf) return Math.round((value1 / outOf) * 50) / 10
    return null
  }
  const plain = s.match(/^(\d+(?:[.,]\d+)?)\s*(?:stars?|★)?$/i)
  if (plain) {
    const n = parseFloat(plain[1].replace(',', '.'))
    return n >= 0 && n <= 10 ? n : null
  }
  return null
}

function sampleRows(rows, max = MAX_PROFILE_ROWS) {
  if (rows.length <= max) return rows
  const step = rows.length / max
  const out = []
  for (let i = 0; i < max; i++) out.push(rows[Math.floor(i * step)])
  return out
}

/** Measure every column: how much text it holds, how unique it is, what its header suggests. */
export function profileColumns(headers, rows) {
  const sample = sampleRows(rows)
  const productNames = PRODUCT_NAMES.map((n) => n.toLowerCase())
  return headers.map((header, index) => {
    const tokens = headerTokens(header)
    let filled = 0
    let totalWords = 0
    let totalLength = 0
    let sentenceLike = 0
    let numeric = 0
    let ratingLike = 0
    let ratingMax = 0
    let ratingInFive = 0
    let brandLike = 0
    const unique = new Set()
    const ratingValues = new Set()
    const examples = []
    for (const row of sample) {
      const value = String(row[index] ?? '').trim()
      if (!value) continue
      filled += 1
      const words = wordCount(value)
      totalWords += words
      totalLength += value.length
      if (words >= 5 && /\s/.test(value)) sentenceLike += 1
      if (/^-?\d+(?:[.,]\d+)?$/.test(value)) numeric += 1
      const rating = parseRating(value)
      if (rating !== null) {
        ratingLike += 1
        ratingMax = Math.max(ratingMax, rating)
        if (rating >= 1 && rating <= 5) ratingInFive += 1
        ratingValues.add(rating)
      }
      const lower = value.toLowerCase()
      if (productNames.some((n) => lower.includes(n))) brandLike += 1
      unique.add(lower)
      if (examples.length < 3 && value.length > 0) examples.push(value)
    }
    const safe = filled || 1
    const stats = {
      filled,
      fillShare: sample.length ? filled / sample.length : 0,
      avgWords: totalWords / safe,
      avgLength: totalLength / safe,
      sentenceShare: sentenceLike / safe,
      uniqueShare: unique.size / safe,
      numericShare: numeric / safe,
      ratingShare: ratingLike / safe,
      ratingInFiveShare: ratingInFive / safe,
      ratingMax,
      ratingDistinct: ratingValues.size,
      brandShare: brandLike / safe,
    }

    // Text column score.
    const textHint = countHits(tokens, TEXT_HINTS) > 0 ? 1 : 0
    const textPenalty = countHits(tokens, TEXT_PENALTIES)
    const textEligible =
      filled > 0 &&
      stats.numericShare < 0.5 &&
      ((stats.avgWords >= 3 && stats.sentenceShare >= 0.1) || (textHint === 1 && textPenalty === 0 && stats.avgWords >= 1.5))
    const textScore = filled
      ? 4 * (Math.min(stats.avgWords, 30) / 30) + 3 * stats.sentenceShare + 1.5 * stats.uniqueShare + 2 * textHint - 1.5 * textPenalty - 3 * stats.numericShare
      : -Infinity

    // Rating column score.
    const ratingHint = countHits(tokens, RATING_HINTS) > 0 ? 1 : 0
    const ratingPenalty = countHits(tokens, RATING_PENALTIES)
    const ratingEligible =
      filled > 0 &&
      stats.avgWords <= 3 &&
      ((ratingHint === 1 && stats.ratingShare >= 0.6) ||
        (ratingPenalty === 0 && stats.ratingShare >= 0.95 && stats.ratingInFiveShare >= 0.95 && stats.ratingDistinct >= 2 && stats.ratingDistinct <= 9))
    const ratingScore = 3 * ratingHint + 2 * stats.ratingShare + stats.ratingInFiveShare - 2 * ratingPenalty

    // Product column score.
    const productHint = countHits(tokens, PRODUCT_HINTS) > 0 ? 1 : 0
    const productPenalty = countHits(tokens, PRODUCT_PENALTIES)
    const productEligible =
      filled > 0 &&
      stats.numericShare < 0.8 &&
      ((productHint === 1 && stats.avgWords <= 8) || (stats.brandShare >= 0.3 && stats.avgWords <= 6))
    const productScore = 3 * productHint + 3 * stats.brandShare - productPenalty - (stats.avgWords > 8 ? 2 : 0)

    return { index, header, stats, examples, textScore, textEligible, ratingScore, ratingEligible, productScore, productEligible }
  })
}

function bestColumn(columns, scoreKey, eligibleKey, exclude = []) {
  let best = null
  for (const col of columns) {
    if (!col[eligibleKey] || exclude.includes(col.index)) continue
    if (!best || col[scoreKey] > best[scoreKey]) best = col
  }
  return best
}

/**
 * Pick the review text column, plus rating and product columns when they exist.
 * `text` is -1 when no column holds usable free text; `error` then explains why in plain words.
 */
export function detectColumns(headers, rows) {
  if (!headers || headers.length === 0 || !rows || rows.length === 0) {
    return { text: -1, rating: -1, product: -1, columns: [], confidence: 'none', error: 'The file has no data rows.' }
  }
  const columns = profileColumns(headers, rows)
  const textCol = bestColumn(columns, 'textScore', 'textEligible')
  if (!textCol) {
    return {
      text: -1,
      rating: -1,
      product: -1,
      columns,
      confidence: 'none',
      error: 'No column in this file looks like review text. Expected one column with sentences in it.',
    }
  }
  const runnerUp = columns
    .filter((c) => c.textEligible && c.index !== textCol.index)
    .sort((a, b) => b.textScore - a.textScore)[0]
  const confidence = !runnerUp || textCol.textScore - runnerUp.textScore >= 1.5 ? 'high' : 'low'
  // A form with a "Pros" box and a "Cons" box holds one review in two columns: read both.
  const partner = findPartnerColumn(columns, textCol)
  const taken = [textCol.index, partner ? partner.index : -1]
  const ratingCol = bestColumn(columns, 'ratingScore', 'ratingEligible', taken)
  const productCol = bestColumn(columns, 'productScore', 'productEligible', [...taken, ratingCol ? ratingCol.index : -1])
  return {
    text: textCol.index,
    extraText: partner ? [partner.index] : [],
    consColumn: partner ? (sideOf(textCol.header) === 'cons' ? textCol.index : partner.index) : -1,
    rating: ratingCol ? ratingCol.index : -1,
    product: productCol ? productCol.index : -1,
    columns,
    confidence: partner ? 'high' : confidence,
    error: '',
  }
}

const PROS_WORDS = ['pros', 'pro', 'likes', 'liked', 'like', 'positives', 'positive', 'good', 'best', 'love', 'loved', 'strengths', 'advantages']
const CONS_WORDS = ['cons', 'con', 'dislikes', 'disliked', 'dislike', 'negatives', 'negative', 'bad', 'worst', 'improve', 'improvements', 'weaknesses', 'disadvantages', 'change']

function sideOf(header) {
  const tokens = headerTokens(header)
  if (tokens.some((t) => CONS_WORDS.includes(t))) return 'cons'
  if (tokens.some((t) => PROS_WORDS.includes(t))) return 'pros'
  return ''
}

function findPartnerColumn(columns, textCol) {
  const side = sideOf(textCol.header)
  if (!side) return null
  const wanted = side === 'pros' ? 'cons' : 'pros'
  return columns.find((c) => c.index !== textCol.index && c.stats.filled > 0 && c.stats.numericShare < 0.5 && c.stats.avgWords >= 3 && sideOf(c.header) === wanted) || null
}

/** Longest review that is mined in full. Longer cells are cut at a sentence end so one cell cannot stall the page. */
export const MAX_REVIEW_CHARS = 6000

function capText(text) {
  if (text.length <= MAX_REVIEW_CHARS) return text
  const head = text.slice(0, MAX_REVIEW_CHARS)
  const stop = Math.max(head.lastIndexOf('. '), head.lastIndexOf('! '), head.lastIndexOf('? '), head.lastIndexOf('\n'))
  if (stop > MAX_REVIEW_CHARS * 0.6) return head.slice(0, stop + 1)
  const space = head.lastIndexOf(' ')
  return space > MAX_REVIEW_CHARS * 0.6 ? head.slice(0, space) : head
}

const NON_ASCII = /[^\x00-\x7F]/
// What text looks like after it was decoded with the wrong encoding. UTF-8 read as Windows 1252
// ("donâ€™t", "cafÃ©"), Mac Roman read as Windows 1252 ("donÕt", "Òbest light I have seenÓ", "cafŽ"),
// Windows 1252 read as Mac Roman ("donít", "ìbest light I have seenî"), and characters no decoder
// could read at all.
const GARBLED_PATTERN = new RegExp(
  [
    '\uFFFD',
    '[\u0080-\u009F]',
    'â€',
    'â‚¬',
    'Ã[\u00A0-\u00BF‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ€]',
    'Â[\u00A0-\u00BF]',
    'ï¿½',
    '\\p{Ll}[À-ÞŠŽŸŒ](?!\\p{Lu})',
    '(?:^|[\\s(])[ÒÔ]\\p{Ll}',
    '(?<=\\s)[ÐÑ](?=\\s)',
    '(?:^|[\\s(])ì\\p{Ll}',
    '\\p{Ll}î(?!\\p{L})',
    '\\b(?:don|can|won|isn|wasn|didn|doesn|couldn|wouldn|shouldn|haven|hasn|aren|weren)ít\\b',
    '\\b(?:it|that|there|he|she|what|let|here)ís\\b',
    '\\bIí(?:m|d|ve|ll)\\b',
  ].join('|'),
  'u',
)

/**
 * True when text shows the marks of a wrong decoding, or holds a character that could not be read.
 * Such text is not what the customer typed, so it is never put in quotation marks.
 */
export function looksGarbled(text) {
  const s = String(text ?? '')
  return NON_ASCII.test(s) && GARBLED_PATTERN.test(s)
}

/**
 * Build review records from table rows using a column mapping. Blank and repeated texts are skipped.
 * `mapping.extraText` lists more text columns that belong to the same review (a Pros and a Cons box);
 * each part keeps its own line, and the part from `mapping.consColumn` is marked as the complaint side.
 * Returns counts for everything that was set aside: blank rows, repeats, cells cut for length and
 * reviews with characters that could not be decoded.
 *
 * Two kinds of review are kept for the themes but marked so their words are never quoted:
 * `damaged` when the text is garbled, or holds non ASCII characters in a file whose encoding was an
 * uncertain guess (`table.uncertainText`); `doubtful` for the first row of a file with no header
 * when that row could be a column title (`table.headerDoubt === 'data'`).
 */
export function extractReviews(table, mapping) {
  const reviews = []
  const seen = new Set()
  let empty = 0
  let repeated = 0
  let truncated = 0
  let damaged = 0
  let doubtful = 0
  if (!table || mapping.text < 0) return { reviews, empty, repeated, truncated, damaged, doubtful }
  const doubtfulRow = table.hadHeader === false && table.headerDoubt === 'data' ? 0 : -1
  const textColumns = [mapping.text, ...(mapping.extraText || []).filter((i) => i >= 0 && i !== mapping.text)].sort((a, b) => a - b)
  const consColumn = textColumns.length > 1 && textColumns.includes(mapping.consColumn) ? mapping.consColumn : -1

  // Ratings on a 10 point scale are halved so the rest of the code can assume 1 to 5.
  let scale = 1
  if (mapping.rating >= 0) {
    let max = 0
    for (const row of table.rows) {
      const r = parseRating(row[mapping.rating])
      if (r !== null && r > max) max = r
    }
    if (max > 5) scale = 2
  }

  table.rows.forEach((row, rowIndex) => {
    let text = ''
    let consFrom = -1
    for (const column of textColumns) {
      const part = String(row[column] ?? '').trim()
      if (!part) continue
      if (text) text += '\n'
      if (column === consColumn) consFrom = text.length
      text += part
    }
    if (!text) {
      empty += 1
      return
    }
    const capped = capText(text)
    if (capped.length < text.length) {
      truncated += 1
      text = capped
    }
    const key = normalizeText(text)
    if (!key) {
      empty += 1
      return
    }
    if (seen.has(key)) {
      repeated += 1
      return
    }
    seen.add(key)
    const rawRating = mapping.rating >= 0 ? parseRating(row[mapping.rating]) : null
    const review = {
      id: reviews.length,
      row: rowIndex,
      text,
      rating: rawRating === null ? null : rawRating / scale,
      product: mapping.product >= 0 ? String(row[mapping.product] ?? '').trim() : '',
    }
    if (consFrom >= 0 && consFrom < text.length) review.consFrom = consFrom
    if (NON_ASCII.test(text) && (table.uncertainText || looksGarbled(text))) {
      review.damaged = true
      if (table.uncertainText) review.uncertain = true
      damaged += 1
    }
    if (rowIndex === doubtfulRow) {
      review.doubtful = true
      doubtful += 1
    }
    reviews.push(review)
  })
  return { reviews, empty, repeated, truncated, damaged, doubtful }
}

/* ────────────────────────────── sentence level mining ────────────────────────────── */

const ABBREVIATION = /(?:^|[^\p{L}])(?:mr|mrs|ms|dr|vs|e\.g|i\.e)$/iu

/** Split text into sentences. Every sentence is an exact slice of the input (only outer spaces trimmed). */
export function splitSentences(text) {
  const s = String(text ?? '')
  const out = []
  let start = 0
  const push = (end) => {
    let a = start
    let b = end
    while (a < b && /\s/.test(s[a])) a += 1
    while (b > a && /\s/.test(s[b - 1])) b -= 1
    if (b > a) out.push({ text: s.slice(a, b), start: a, end: b })
    start = end
  }
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (ch === '\n' || ch === '\r') {
      push(i)
      start = i + 1
      continue
    }
    if (ch === '.' || ch === '!' || ch === '?' || ch === '…') {
      let j = i + 1
      while (j < s.length && /[.!?…]/.test(s[j])) j += 1
      while (j < s.length && /["'”’)\]]/.test(s[j])) j += 1
      const next = s[j]
      const isDecimal = ch === '.' && /\d/.test(s[i - 1] || '') && /\d/.test(s[i + 1] || '')
      const isAbbreviation = ch === '.' && ABBREVIATION.test(s.slice(Math.max(0, i - 5), i))
      if (!isDecimal && !isAbbreviation && (next === undefined || /\s/.test(next))) {
        push(j)
        i = j - 1
      }
    }
  }
  push(s.length)
  return out
}

/** Compile a word list into fast lookups. Each hit reports the original entry so hits can be counted once. */
function compileLexicon(groups) {
  // groups: [{ key, words }]
  const tokens = new Map()
  const prefixes = []
  const phrases = []
  for (const group of groups) {
    for (const raw of group.words) {
      const entry = raw.toLowerCase()
      if (entry.endsWith('*')) {
        prefixes.push({ prefix: normalizeText(entry.slice(0, -1)), key: group.key, entry })
      } else if (/\s/.test(entry.trim())) {
        phrases.push({ phrase: ` ${normalizeText(entry)} `, key: group.key, entry })
      } else {
        const t = stem(normalizeText(entry))
        if (!tokens.has(t)) tokens.set(t, [])
        tokens.get(t).push({ key: group.key, entry })
      }
    }
  }
  return { tokens, prefixes, phrases }
}

function describeSentence(text) {
  const norm = normalizeText(text)
  const rawTokens = norm ? norm.split(' ') : []
  return { norm: ` ${norm} `, rawTokens, tokens: rawTokens.map(stem) }
}

/** Returns Map(groupKey -> Set(entries matched)). */
function matchLexicon(lexicon, info) {
  const hits = new Map()
  const add = (key, entry) => {
    if (!hits.has(key)) hits.set(key, new Set())
    hits.get(key).add(entry)
  }
  for (let i = 0; i < info.tokens.length; i++) {
    const found = lexicon.tokens.get(info.tokens[i])
    if (found) for (const f of found) add(f.key, f.entry)
    if (lexicon.prefixes.length) {
      const raw = info.rawTokens[i]
      for (const p of lexicon.prefixes) if (raw.startsWith(p.prefix)) add(p.key, p.entry)
    }
  }
  for (const p of lexicon.phrases) if (info.norm.includes(p.phrase)) add(p.key, p.entry)
  return hits
}

const SENTIMENT_LEXICON = compileLexicon([
  { key: 'pos', words: POSITIVE_WORDS },
  { key: 'neg', words: NEGATIVE_WORDS },
])
const CONCRETE_LEXICON = compileLexicon([{ key: 'concrete', words: CONCRETE_WORDS }])
const CHANGE_LEXICON = compileLexicon([{ key: 'change', words: CHANGE_PHRASES }])
const PRODUCT_PATTERN = new RegExp(`\\b(${PRODUCT_NAMES.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})s?\\b`, 'i')

const NOT_NEGATIVE_BY_FIRST_TOKEN = (() => {
  const map = new Map()
  for (const phrase of NOT_NEGATIVE_PHRASES) {
    const tokens = normalizeText(phrase).split(' ')
    if (!map.has(tokens[0])) map.set(tokens[0], [])
    map.get(tokens[0]).push(tokens)
  }
  return map
})()

/** Positions of the tokens that sit inside a phrase like "loses interest": not a pain, whatever the words. */
function maskedPositions(info) {
  let masked = null
  const tokens = info.rawTokens
  for (let i = 0; i < tokens.length; i++) {
    const options = NOT_NEGATIVE_BY_FIRST_TOKEN.get(tokens[i])
    if (!options) continue
    for (const phrase of options) {
      let ok = i + phrase.length <= tokens.length
      for (let k = 1; ok && k < phrase.length; k++) if (tokens[i + k] !== phrase[k]) ok = false
      if (!ok) continue
      if (!masked) masked = new Set()
      for (let k = 0; k < phrase.length; k++) masked.add(i + k)
    }
  }
  return masked
}

/** Positive and negative word counts with simple negation handling ("no more fumbling" counts as a win). */
function sentiment(info) {
  let pos = 0
  let neg = 0
  let painMention = false
  const masked = maskedPositions(info)
  // Phrases are looked up in the sentence with the masked words blanked out.
  const norm = masked ? ` ${info.rawTokens.map((t, i) => (masked.has(i) ? '_' : t)).join(' ')} ` : info.norm
  const negatedAt = (i) => {
    for (let k = Math.max(0, i - 4); k < i; k++) if (NEGATIONS.has(info.rawTokens[k])) return true
    return false
  }
  const seen = new Set()
  for (let i = 0; i < info.tokens.length; i++) {
    const found = SENTIMENT_LEXICON.tokens.get(info.tokens[i]) || []
    const prefixHits = SENTIMENT_LEXICON.prefixes.filter((p) => info.rawTokens[i].startsWith(p.prefix))
    for (const f of [...found, ...prefixHits]) {
      if (masked && masked.has(i) && f.key === 'neg') continue
      if (seen.has(f.entry)) continue
      seen.add(f.entry)
      const negated = negatedAt(i)
      if (f.key === 'neg') painMention = true
      if ((f.key === 'pos') !== negated) pos += 1
      else neg += 1
    }
  }
  for (const p of SENTIMENT_LEXICON.phrases) {
    if (!(p.key === 'neg' ? norm : info.norm).includes(p.phrase) || seen.has(p.entry)) continue
    seen.add(p.entry)
    if (p.key === 'pos') pos += 1
    else {
      neg += 1
      painMention = true
    }
  }
  return { pos, neg, painMention }
}

/**
 * Score a sentence for how quotable it is as ad copy raw material.
 * Rewards: a readable length, first person voice, emotion, concrete detail, product mentions,
 * a before and after turn. Penalises fragments, rambles, shouting and links.
 */
export function scoreSentence(text, { rating = null } = {}) {
  const info = describeSentence(text)
  const words = wordCount(text)
  const features = { words }
  let score = 0

  if (words >= 6 && words <= 24) score += 3
  else if ((words >= 4 && words <= 5) || (words >= 25 && words <= 32)) score += 1.5
  else if (words < 4) score -= 3
  else score -= 1

  features.firstPerson = info.rawTokens.some((t) => FIRST_PERSON.has(t))
  if (features.firstPerson) score += 1.5

  const { pos, neg, painMention } = sentiment(info)
  features.emotion = pos + neg
  score += Math.min(features.emotion, 2) * 1.2

  const concrete = matchLexicon(CONCRETE_LEXICON, info).get('concrete')
  features.concrete = (concrete ? concrete.size : 0) + (/\d/.test(text) ? 1 : 0)
  score += Math.min(features.concrete, 2)

  features.product = PRODUCT_PATTERN.test(text)
  if (features.product) score += 1

  features.change = matchLexicon(CHANGE_LEXICON, info).has('change')
  if (features.change) score += 1

  const letters = text.replace(/[^\p{L}]/gu, '')
  if (letters.length >= 8 && letters === letters.toUpperCase()) score -= 1
  if (/https?:\/\/|www\.|@\w+\.\w+/.test(text)) score -= 3
  if (/\?\s*$/.test(text)) score -= 0.5

  let polarity = 'neutral'
  if (pos > neg) polarity = 'positive'
  else if (neg > pos) polarity = 'negative'
  else if (rating !== null && rating <= 2) polarity = 'negative'
  else if (rating !== null && rating >= 4) polarity = 'positive'

  return { score: Math.round(score * 100) / 100, polarity, pain: painMention, features, info }
}

/* ────────────────────────────── themes ────────────────────────────── */

function bestLink(entries, concept) {
  const hints = new Set(concept.hints.map((h) => stem(h.toLowerCase())))
  const words = new Set(concept.words.filter((w) => !/[\s*]/.test(w)).map((w) => stem(normalizeText(w))))
  let best = ''
  let bestScore = 0
  for (const entry of entries || []) {
    const strong = new Set(entryTokens(entry))
    const idTokens = new Set(entryTokens({ id: entry.id, label: '' }))
    const weak = new Set(entryTokens({ id: '', label: '', description: entry.description }, { includeDescription: true }))
    let score = 0
    let hits = 0
    for (const t of strong) {
      // A hit on the id (the curated slug) counts a little more than a hit on the label.
      const bonus = idTokens.has(t) ? 1 : 0
      if (hints.has(t)) {
        score += 3 + bonus
        hits += 1
      } else if (words.has(t)) {
        score += 1.5 + bonus
        hits += 1
      }
    }
    let weakScore = 0
    for (const t of weak) {
      if (strong.has(t)) continue
      if (hints.has(t)) weakScore += 1
      else if (words.has(t)) weakScore += 0.5
    }
    score += Math.min(weakScore, 3)
    // Tie breaker: prefer the entry whose own name is mostly covered by the concept.
    const ranked = score + (strong.size ? hits / strong.size : 0)
    // The entry's own name must be hit. Words that only appear in its description are not enough,
    // or "soft" in a description would tie Quality of light to an unrelated angle.
    if (hits > 0 && score >= 3 && ranked > bestScore) {
      bestScore = ranked
      best = entry.id
    }
  }
  return best
}

/**
 * Build the list of theme definitions for a taxonomy: every built in concept, linked to the angle
 * and pain point it belongs to when such an entry exists, plus one theme for each angle or pain
 * point that no concept covers (matched on the words in its own id, label and keywords).
 */
export function buildThemeDefinitions(taxonomy) {
  const defs = CONCEPTS.map((concept) => ({
    id: `concept:${concept.key}`,
    label: concept.label,
    words: concept.words,
    not: concept.not || [],
    lines: concept.lines || [],
    needsProof: Boolean(concept.needsProof),
    angle: bestLink(taxonomy.angles, concept),
    painPoint: bestLink(taxonomy.painPoints, concept),
    catchAll: false,
  }))
  const coveredAngles = new Set(defs.map((d) => d.angle).filter(Boolean))
  const coveredPains = new Set(defs.map((d) => d.painPoint).filter(Boolean))
  const addOwn = (entry, field, covered) => {
    if (covered.has(entry.id)) return
    // Labels are free form sentences, so only the id slug and any explicit keywords are used here.
    const words = [...new Set(entryTokens({ id: entry.id, label: '', keywords: entry.keywords }))].filter(
      (t) => t.length >= 4 && !GENERIC_WORDS.has(t) && !STOPWORDS.has(t),
    )
    if (words.length === 0) return
    defs.push({
      id: `taxonomy:${field}:${entry.id}`,
      label: entry.label,
      words,
      lines: [],
      needsProof: false,
      angle: field === 'angle' ? entry.id : '',
      painPoint: field === 'painPoint' ? entry.id : '',
      catchAll: false,
    })
  }
  for (const entry of taxonomy.angles || []) addOwn(entry, 'angle', coveredAngles)
  for (const entry of taxonomy.painPoints || []) addOwn(entry, 'painPoint', coveredPains)
  return defs
}

function buildPersonaMatcher(taxonomy) {
  const groups = []
  for (const signal of PERSONA_SIGNALS) {
    const id = findEntryByHints(taxonomy.personas, signal.hints)
    if (id) groups.push({ key: id, words: signal.words })
  }
  // Personas without a built in signal are matched on the words of their own label.
  const covered = new Set(groups.map((g) => g.key))
  for (const persona of taxonomy.personas || []) {
    if (covered.has(persona.id)) continue
    const words = entryTokens(persona).filter((t) => t.length >= 5 && !GENERIC_WORDS.has(t))
    if (words.length) groups.push({ key: persona.id, words })
  }
  return compileLexicon(groups)
}

function detectProduct(review, sentenceText) {
  const inSentence = sentenceText.match(PRODUCT_PATTERN)
  if (inSentence) return PRODUCT_NAMES.find((n) => n.toLowerCase() === inSentence[1].toLowerCase()) || inSentence[1]
  if (review.product) {
    const inColumn = review.product.match(PRODUCT_PATTERN)
    if (inColumn) return PRODUCT_NAMES.find((n) => n.toLowerCase() === inColumn[1].toLowerCase()) || inColumn[1]
    return review.product.length <= 40 ? review.product : ''
  }
  const inReview = review.text.match(PRODUCT_PATTERN)
  return inReview ? PRODUCT_NAMES.find((n) => n.toLowerCase() === inReview[1].toLowerCase()) || inReview[1] : ''
}

const EMOTION_BY_FIRST_TOKEN = (() => {
  const map = new Map()
  for (const norm of new Set(EMOTION_PHRASES.map((p) => normalizeText(p)))) {
    const tokens = norm.split(' ')
    if (!map.has(tokens[0])) map.set(tokens[0], [])
    map.get(tokens[0]).push(tokens)
  }
  // Longest phrases first, so a short phrase inside a longer one is not counted twice.
  for (const list of map.values()) list.sort((x, y) => y.length - x.length)
  return map
})()

const MAX_PHRASES_PER_SENTENCE = 12

/** One pass over the tokens. Cost grows with the length of the sentence and nothing else. */
function findEmotionPhrases(info) {
  const found = []
  const tokens = info.rawTokens
  for (let i = 0; i < tokens.length && found.length < MAX_PHRASES_PER_SENTENCE; i++) {
    const options = EMOTION_BY_FIRST_TOKEN.get(tokens[i])
    if (!options) continue
    for (const phrase of options) {
      let ok = i + phrase.length <= tokens.length
      for (let k = 1; ok && k < phrase.length; k++) if (tokens[i + k] !== phrase[k]) ok = false
      if (!ok) continue
      const before = tokens[i - 1]
      const text = phrase.join(' ')
      found.push(before && INTENSIFIERS.has(before) ? `${before} ${text}` : text)
      i += phrase.length - 1
      break
    }
  }
  return found
}

const NEGATIVE_PHRASE = compileLexicon([{ key: 'neg', words: NEGATIVE_WORDS }])

function phrasePolarity(phrase) {
  const info = describeSentence(phrase)
  return matchLexicon(NEGATIVE_PHRASE, info).has('neg') ? 'negative' : 'positive'
}

const THING_LEXICON = compileLexicon([{ key: 'thing', words: THING_WORDS }])

/** A phrase hit says more about the topic than a single word, so it counts double. */
function hitWeight(entries) {
  let weight = 0
  for (const entry of entries) weight += /\s/.test(entry.trim()) ? 2 : 1
  return weight
}

/** Does this sentence contain at least one entry from every word group of a written line? */
function supportsLine(line, info) {
  return (line.all || []).every((group) =>
    group.some((raw) => {
      const term = raw.toLowerCase()
      if (term.endsWith('*')) {
        const prefix = normalizeText(term.slice(0, -1))
        return info.rawTokens.some((t) => t.startsWith(prefix))
      }
      const norm = normalizeText(term)
      if (norm.includes(' ')) return info.norm.includes(` ${norm} `)
      return info.tokens.includes(stem(norm))
    }),
  )
}

// Words that must never name an "Also mentioned" theme: they carry feeling, count things or set a
// scene, but they are not a topic.
const NOT_A_TOPIC = (() => {
  const set = new Set()
  const addAll = (list) => {
    for (const raw of list) for (const t of normalizeText(String(raw).replace('*', '')).split(' ')) if (t) set.add(stem(t))
  }
  addAll(POSITIVE_WORDS)
  addAll(NEGATIVE_WORDS)
  addAll(CONCRETE_WORDS)
  addAll(EMOTION_PHRASES)
  addAll(CHANGE_PHRASES)
  for (const signal of PERSONA_SIGNALS) addAll(signal.words)
  addAll('one two three four five six seven eight nine ten eleven twelve twenty thirty forty fifty hundred thousand first second third half dozen couple several few'.split(' '))
  addAll('monday tuesday wednesday thursday friday saturday sunday january february march april june july august september october november december today yesterday tomorrow weekend'.split(' '))
  addAll('about after again almost along already always among because before behind below between during enough every might never often other rather since their there these thing those through under until where which while whole without would should could wish hope'.split(' '))
  return set
})()

// "I was afraid I would rip it": a worry about the product, not a story about the old way.
const FEAR_OF_PRODUCT = new RegExp(`\\b(?:it|them|this one|these)\\b|${PRODUCT_PATTERN.source}`, 'i')

/** A grumble about the product as it is now, whatever the star rating. Old way stories do not count. */
function isGripe(sentence) {
  return sentence.complaint || (sentence.pain && sentence.polarity === 'negative' && !sentence.oldWay)
}

/**
 * Incremental miner so the UI can feed thousands of reviews in chunks without blocking.
 * Call add(review) for each review, then finish().
 */
export function createMiner(taxonomy, { quotesPerTheme = 6 } = {}) {
  const definitions = buildThemeDefinitions(taxonomy)
  const themeLexicon = compileLexicon(definitions.map((d) => ({ key: d.id, words: d.words })))
  // Phrases that use a theme's word in another sense ("fast shipping" is not speed on set).
  const exclusions = definitions.filter((d) => d.not && d.not.length > 0)
  const exclusionLexicon = exclusions.length ? compileLexicon(exclusions.map((d) => ({ key: d.id, words: d.not }))) : null
  const personaLexicon = buildPersonaMatcher(taxonomy)
  const themeOrder = new Map(definitions.map((d, i) => [d.id, i]))

  const themeData = new Map(definitions.map((d) => [d.id, { def: d, sentences: [], reviewIds: new Set(), positive: 0, negative: 0, complaints: 0, complaintReviews: new Set(), primary: 0 }]))
  const unassigned = []
  const allSentences = []
  let candidatePool = []
  const phraseCounts = new Map()
  const productCounts = new Map()
  const reviews = []
  let ratingSum = 0
  let ratingCount = 0
  let voiceCount = 0
  let damagedSentences = 0
  const reviewPolarity = { positive: 0, negative: 0, neutral: 0 }

  function add(review) {
    reviews.push(review)
    if (review.rating !== null && review.rating !== undefined) {
      ratingSum += review.rating
      ratingCount += 1
    }
    const reviewInfo = describeSentence(review.text)
    const personaHits = [...matchLexicon(personaLexicon, reviewInfo).entries()].sort((a, b) => b[1].size - a[1].size)
    const personas = personaHits.slice(0, 3).map(([id]) => id)

    let pos = 0
    let neg = 0
    let hasVoice = false
    // Does the reader of this sentence already know which thing "it" is?
    let contextNamesThing = true
    const pieces = splitSentences(review.text)
    for (let index = 0; index < pieces.length; index++) {
      const piece = pieces[index]
      const scored = scoreSentence(piece.text, { rating: review.rating })
      if (scored.features.firstPerson || scored.features.emotion > 0) hasVoice = true
      const fromCons = review.consFrom !== undefined && piece.start >= review.consFrom
      const polarity = fromCons ? 'negative' : scored.polarity
      if (polarity === 'positive') pos += 1
      if (polarity === 'negative') neg += 1
      // Not what the customer typed: unreadable or garbled characters, or any non ASCII character
      // when the file's encoding was an uncertain guess.
      const garbled = looksGarbled(piece.text) || Boolean(review.uncertain && NON_ASCII.test(piece.text))
      if (garbled) damagedSentences += 1
      // Also never quoted: the first row of a file with no header, when it could be a column title.
      const damaged = garbled || Boolean(review.doubtful)

      if (!damaged) {
        for (const phrase of findEmotionPhrases(scored.info)) phraseCounts.set(phrase, (phraseCounts.get(phrase) || 0) + 1)
      }

      const hits = matchLexicon(themeLexicon, scored.info)
      if (exclusionLexicon && hits.size > 0) for (const id of matchLexicon(exclusionLexicon, scored.info).keys()) hits.delete(id)
      // How strongly the sentence belongs to each theme: its distinct theme words, phrases counting double.
      const ranked = [...hits.entries()].map(([id, set]) => [id, hitWeight(set)]).sort((a, b) => b[1] - a[1] || themeOrder.get(a[0]) - themeOrder.get(b[0]))
      const themeIds = ranked.map(([id]) => id)
      const themeHits = Object.fromEntries(ranked)
      const topHits = ranked.length ? ranked[0][1] : 0
      const hurts = fromCons || scored.pain || polarity === 'negative'
      const happyReview = review.rating == null || review.rating >= 4
      // Pain told in the past tense inside a happy review is the old way of working: hook material.
      // So is the reviewer's own fear: "I panicked" in a five star review is how things were before.
      const oldWay =
        !fromCons &&
        polarity === 'negative' &&
        happyReview &&
        (scored.features.change || OLD_WAY_PATTERN.test(piece.text) || (review.rating != null && OWN_FEAR_PATTERN.test(piece.text) && !FEAR_OF_PRODUCT.test(piece.text)))
      const sentence = {
        text: piece.text,
        score: scored.score,
        polarity,
        pain: hurts,
        oldWay,
        // A complaint is a pain voiced in an unhappy review (or, with no rating, any pain that is not
        // about the old way), so it is probably about this product. The Cons box always is.
        complaint: fromCons || (hurts && !oldWay && (review.rating != null ? review.rating <= 3 : polarity === 'negative')),
        damaged,
        words: scored.features.words,
        reviewId: review.id,
        rating: review.rating ?? null,
        product: detectProduct(review, piece.text),
        personas,
        themeIds,
        themeHits,
        topHits,
        primaryTheme: themeIds[0] || '',
        contextNamesThing: index === 0 || contextNamesThing,
      }
      contextNamesThing = PRODUCT_PATTERN.test(piece.text) || matchLexicon(THING_LEXICON, scored.info).has('thing')
      allSentences.push(sentence)
      if (!damaged && sentence.words >= 5 && sentence.words <= 40 && sentence.score >= 3) {
        candidatePool.push(sentence)
        if (candidatePool.length > 6000) candidatePool = candidatePool.sort((a, b) => b.score - a.score).slice(0, 3000)
      }
      if (themeIds.length === 0) {
        if (sentence.words >= 4 && !damaged) unassigned.push({ sentence, info: scored.info })
      }
      for (const id of themeIds) {
        const data = themeData.get(id)
        data.sentences.push(sentence)
        data.reviewIds.add(review.id)
        if (sentence.polarity === 'positive') data.positive += 1
        if (sentence.polarity === 'negative') data.negative += 1
        if (isGripe(sentence)) {
          data.complaints += 1
          data.complaintReviews.add(review.id)
        }
        if (id === sentence.primaryTheme) data.primary += 1
      }
    }
    if (hasVoice) voiceCount += 1
    if (review.rating !== null && review.rating !== undefined) {
      if (review.rating >= 4) reviewPolarity.positive += 1
      else if (review.rating <= 2) reviewPolarity.negative += 1
      else reviewPolarity.neutral += 1
    } else if (pos > neg) reviewPolarity.positive += 1
    else if (neg > pos) reviewPolarity.negative += 1
    else reviewPolarity.neutral += 1

    if (review.product) productCounts.set(review.product, (productCounts.get(review.product) || 0) + 1)
  }

  /** Quotability plus how squarely the sentence sits in the theme, so a theme leads with its own quotes. */
  function rankInTheme(sentence, themeId) {
    if (!themeId) return sentence.score
    const hits = sentence.themeHits[themeId] || 0
    return sentence.score + (sentence.primaryTheme === themeId ? 2 : -1) + Math.min(hits - 1, 2) * 1.5
  }

  function pickQuotes(sentences, limit, { filter, themeId = '', demote = null } = {}) {
    const rank = (s) => rankInTheme(s, themeId) - (demote && demote(s) ? 4 : 0)
    const pool = (filter ? sentences.filter(filter) : sentences)
      .filter((s) => !s.damaged && s.words >= 4 && s.words <= 40)
      .slice()
      .sort((a, b) => rank(b) - rank(a) || a.reviewId - b.reviewId)
      .slice(0, 40)
    const deduper = createDeduper()
    const usedReviews = new Set()
    const picked = []
    // First pass: one quote per review. Second pass: fill up if there are few reviews.
    for (const pass of [0, 1]) {
      for (const s of pool) {
        if (picked.length >= limit) break
        if (picked.includes(s)) continue
        if (pass === 0 && usedReviews.has(s.reviewId)) continue
        if (deduper.find(s.text)) continue
        deduper.add(s.text)
        usedReviews.add(s.reviewId)
        picked.push(s)
      }
    }
    return picked
  }

  function catchAllThemes() {
    if (unassigned.length === 0) return []
    const docFreq = new Map()
    const bySentence = new Map()
    const isTopic = (t) => t.length >= 5 && !/\d/.test(t) && !STOPWORDS.has(t) && !GENERIC_WORDS.has(t) && !NOT_A_TOPIC.has(stem(t))
    for (const { sentence, info } of unassigned) {
      const content = info.rawTokens.filter(isTopic).map(stem)
      const terms = new Set(content)
      for (let i = 0; i < content.length - 1; i++) terms.add(`${content[i]} ${content[i + 1]}`)
      bySentence.set(sentence, terms)
      for (const term of terms) {
        if (!docFreq.has(term)) docFreq.set(term, new Set())
        docFreq.get(term).add(sentence.reviewId)
      }
    }
    const minReviews = Math.max(3, Math.ceil(reviews.length * 0.04))
    const ranked = [...docFreq.entries()]
      .filter(([, ids]) => ids.size >= minReviews)
      // Bigrams are more specific, so give them a small boost.
      .sort((a, b) => b[1].size * (b[0].includes(' ') ? 1.4 : 1) - a[1].size * (a[0].includes(' ') ? 1.4 : 1))
    const themes = []
    const usedWords = new Set()
    for (const [term, ids] of ranked) {
      if (themes.length >= 3) break
      const parts = term.split(' ')
      if (parts.some((p) => usedWords.has(p))) continue
      parts.forEach((p) => usedWords.add(p))
      const sentences = unassigned.filter(({ sentence }) => bySentence.get(sentence).has(term)).map((u) => u.sentence)
      const gripes = sentences.filter(isGripe)
      const complaints = gripes.length
      themes.push({
        def: { id: `other:${term}`, label: `Also mentioned: ${term}`, term, lines: [], needsProof: false, angle: '', painPoint: '', catchAll: true },
        sentences,
        reviewIds: ids,
        positive: sentences.filter((s) => s.polarity === 'positive').length,
        negative: sentences.filter((s) => s.polarity === 'negative').length,
        complaints,
        complaintReviews: new Set(gripes.map((s) => s.reviewId)),
        primary: sentences.length,
      })
    }
    return themes
  }

  /** For each written line of a theme, the sentences that back that exact line, best first. */
  function lineSupport(t) {
    if (!t.def.lines || t.def.lines.length === 0) return []
    const pool = t.sentences
      .filter((s) => !s.damaged && s.words >= 5 && s.words <= 40)
      .sort((a, b) => rankInTheme(b, t.def.id) - rankInTheme(a, t.def.id) || a.reviewId - b.reviewId)
      .slice(0, 300)
      .map((s) => ({ s, info: describeSentence(s.text) }))
    return t.def.lines
      .map((line) => ({ line, quotes: pool.filter(({ info }) => supportsLine(line, info)).map(({ s }) => s).slice(0, 8) }))
      .filter((entry) => entry.quotes.length > 0)
  }

  function finish() {
    const allThemeData = [...themeData.values(), ...catchAllThemes()].filter((t) => t.reviewIds.size > 0)
    const themes = allThemeData
      .map((t) => {
        for (const s of t.sentences) if (t.def.catchAll && !s.primaryTheme) s.primaryTheme = t.def.id
        const themeId = t.def.catchAll ? '' : t.def.id
        const own = (s) => s.primaryTheme === t.def.id
        // Mostly grumbles about the product itself: worth reading, not worth turning into hooks.
        // "Mostly" means more than half of what is said, from at least two reviews. One grumble out
        // of two sentences says nothing about a theme.
        const complaintLed = t.complaintReviews.size >= 2 && t.complaints * 2 > t.sentences.length
        return {
          id: t.def.id,
          label: t.def.label,
          angle: t.def.angle,
          painPoint: t.def.painPoint,
          catchAll: t.def.catchAll,
          term: t.def.term || '',
          needsProof: t.def.needsProof,
          reviewCount: t.reviewIds.size,
          mentions: t.sentences.length,
          positive: t.positive,
          negative: t.negative,
          complaints: t.complaints,
          complaintLed,
          // A theme that is mostly praise leads with praise; the grumbles follow.
          quotes: pickQuotes(t.sentences, quotesPerTheme, { themeId, demote: complaintLed ? null : isGripe }),
          // A pain is listed under the one theme it belongs to most.
          painQuotes: pickQuotes(t.sentences, 3, { filter: (s) => s.pain && own(s), themeId }),
          painCount: t.sentences.filter((s) => s.pain && s.polarity === 'negative' && own(s)).length,
          struggleQuotes: pickQuotes(t.sentences, 3, { filter: (s) => s.oldWay, themeId }),
          support: lineSupport(t),
        }
      })
      .filter((t) => t.quotes.length > 0)
      .sort((a, b) => Number(a.catchAll) - Number(b.catchAll) || b.reviewCount - a.reviewCount || b.mentions - a.mentions)

    const painPoints = themes
      .filter((t) => t.painQuotes.length > 0 && t.painCount > 0)
      .map((t) => ({ themeId: t.id, label: t.label, painPoint: t.painPoint, count: t.painCount, quotes: t.painQuotes }))
      .sort((a, b) => b.count - a.count)

    const phrases = [...phraseCounts.entries()]
      .map(([phrase, count]) => ({ phrase, count, polarity: phrasePolarity(phrase) }))
      .sort((a, b) => b.count - a.count || a.phrase.localeCompare(b.phrase))
      .slice(0, 16)

    const quotes = pickQuotes(allSentences, 12)
    const products = [...productCounts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count)
    const candidates = candidatePool.sort((a, b) => b.score - a.score || a.reviewId - b.reviewId).slice(0, 3000)

    return {
      stats: {
        reviews: reviews.length,
        sentences: allSentences.length,
        withRating: ratingCount,
        avgRating: ratingCount ? Math.round((ratingSum / ratingCount) * 10) / 10 : null,
        positive: reviewPolarity.positive,
        negative: reviewPolarity.negative,
        neutral: reviewPolarity.neutral,
        products,
        damagedSentences,
      },
      themes,
      painPoints,
      phrases,
      quotes,
      // Every sentence that could become a hook. buildReviewHooks grades and gates them.
      candidates,
      // Reviews are written by people about their own experience. If almost nothing reads that way,
      // the file is probably not review data and the UI says so.
      looksLikeReviews: reviews.length > 0 && voiceCount / reviews.length >= 0.2,
      reviews,
    }
  }

  return { add, finish }
}

export function mineReviews(reviews, taxonomy, options) {
  const miner = createMiner(taxonomy, options)
  for (const review of reviews) miner.add(review)
  return miner.finish()
}

/**
 * Same as mineReviews, but yields to the event loop so the page stays responsive: after every
 * `chunkSize` reviews or `chunkChars` characters, whichever comes first. Reviews are capped in
 * length when they are extracted, so no single step can run long.
 */
export async function mineReviewsAsync(reviews, taxonomy, { chunkSize = 400, chunkChars = 120_000, onProgress, pause, ...options } = {}) {
  const miner = createMiner(taxonomy, options)
  const rest = pause || (() => new Promise((resolve) => setTimeout(resolve, 0)))
  let count = 0
  let chars = 0
  for (let i = 0; i < reviews.length; i++) {
    miner.add(reviews[i])
    count += 1
    chars += reviews[i].text.length
    if (count >= chunkSize || chars >= chunkChars) {
      count = 0
      chars = 0
      if (onProgress) onProgress((i + 1) / reviews.length)
      await rest()
    }
  }
  if (onProgress) onProgress(1)
  return miner.finish()
}

/* ────────────────────────────── hook building ────────────────────────────── */

/** Text inside straight or curly double quotes. */
export function quotedSpans(text) {
  const spans = []
  const pattern = /"([^"]+)"|“([^”]+)”/g
  let match
  while ((match = pattern.exec(String(text ?? ''))) !== null) spans.push(match[1] ?? match[2])
  return spans
}

/**
 * What a review hook is, worked out from the hook itself so it stays true in favorites and exports:
 * 'customerWords' when the words in quotation marks are a slice of the review shown with it,
 * 'themeLine' when the line was written from a theme and the review only backs it up.
 */
export function reviewHookKind(hook) {
  if (!hook || hook.source !== 'review') return ''
  // A hook read back from storage can hold anything: only a real string counts as a quote.
  const quote = typeof hook.quote === 'string' ? hook.quote : ''
  if (!quote) return 'customerWords'
  return quotedSpans(typeof hook.text === 'string' ? hook.text : '').some((span) => span.trim() !== '' && quote.includes(span)) ? 'customerWords' : 'themeLine'
}

function trimSpan(text) {
  return text.replace(/^[\s,;:\-(]+/, '').replace(/[\s,;:\-(]+$/, '')
}

const OPENING_JOINER = /^(?:and|but|so|because|which|or|also|plus|though|although|then|yet|however|otherwise|still|especially|even|that said|either way|other than that|oh)\b/i
// Words that point at something said earlier.
const OPENING_POINTER = /^(?:it|its|it's|it’s|this|that|that's|that’s|these|those|they|they're|they’re|them|he|she|both|mine|ours|one)\b/i
// "The new one is lighter": lighter than what? Nothing inside the span can answer that.
const OPENING_COMPARES = /^(?:the|my|this|that) (?:new|newer|old|older|other|first|second|last|same|bigger|smaller|larger|latest|original) (?:one|ones|version|model)\b/i
// "It" at the start of a sentence in a product review is the product, as long as the review has just named it.
const OPENING_IS_PRODUCT = /^(?:it|it's|it’s|this|these|they|they're|they’re)\b/i
const TRAILING_POINTER = /\b(?:it|them|that|those|one|ones|him|her|there|this|these)[.!?]*$/i
// "bought this", "without it": the pointer is the product. "If a setup takes too long I skip it": the pointer is named in the span.
const TRAILING_IS_PRODUCT = /\b(?:without|before|bought|buy|own|owned|use|used|using|love|loved|trust|recommend|grab|carry|pack|packed|have|had|got|tried|keep|bring|ordered|purchased|returning|returned)\s+(?:it|them|this|these|one)[.!?]*$/i
const NAMED_EARLIER = /^(?:if|when|whenever|once|every time)\s+(?:a|an|the|my|your)\s+\p{L}+/iu
const JOINED_CLAUSE = /;\s+|,\s+(?:and|but|so)\s+(?=(?:i|i'm|i’m|i've|i’ve|we|my|our|the|it|it's|it’s|this|now|that|they|there)\b)/gi

function namesThing(text) {
  return PRODUCT_PATTERN.test(text) || matchLexicon(THING_LEXICON, describeSentence(text)).has('thing')
}

/** The longest quote that is still a hook. Past this a sentence is cut at a clause or left out. */
const MAX_SPAN_WORDS = 20
// A code or a number, a delimiter with no space after it, a short cell, another delimiter.
const ROW_DEBRIS = /^\S*\d\S*[,;|\t]\S[^,;|\t]{0,25}[,;|\t]\S|^[^\s,;|]{1,25}[,;|\t]\d{1,2}(?:\.\d)?[,;|\t]\S/

/** Why a span cannot stand on its own in an ad, or '' when it can. `implied` is set when "it" leans on the product. */
function standaloneProblem(span, { contextNamesThing = false } = {}) {
  const words = wordCount(span)
  if (words < 6) return { problem: 'too short' }
  if (OPENING_JOINER.test(span)) return { problem: 'starts mid thought' }
  if (OPENING_COMPARES.test(span)) return { problem: 'compares with something outside the quote' }
  let implied = false
  if (OPENING_POINTER.test(span)) {
    const rest = span.replace(OPENING_POINTER, '')
    if (!namesThing(rest)) {
      if (!(OPENING_IS_PRODUCT.test(span) && contextNamesThing)) return { problem: 'opens with a pronoun that points at nothing' }
      implied = true
    }
  }
  if (TRAILING_POINTER.test(span) && !TRAILING_IS_PRODUCT.test(span) && !NAMED_EARLIER.test(span)) return { problem: 'ends on a pronoun that points at nothing' }
  const last = normalizeText(span).split(' ').pop()
  if (DANGLING_ENDS.has(last) && !TRAILING_POINTER.test(span)) return { problem: 'cut mid thought' }
  return { problem: '', implied }
}

/**
 * The words to put in quotation marks: the whole sentence when it is short enough to be a hook,
 * otherwise one complete clause cut at a real boundary (a semicolon, or a comma before "and", "but"
 * or "so" followed by a new subject). Always an exact slice of the sentence, never reworded.
 * Returns null when no part of the sentence stands on its own: it is cut mid thought, opens or ends
 * on a pronoun with nothing to point at, or is simply too long.
 */
export function standaloneSpan(sentenceText, { maxWords = MAX_SPAN_WORDS, contextNamesThing = false } = {}) {
  const text = String(sentenceText ?? '').trim()
  if (!text || /["“”�]/.test(text) || hasDash(text) || /https?:\/\/|www\.|@\w+\.\w+/.test(text)) return null
  const letters = text.replace(/[^\p{L}]/gu, '')
  if (letters.length >= 8 && letters === letters.toUpperCase()) return null
  // A line that ends on a colon or a comma only introduces what comes next.
  if (/[:,]$/.test(text)) return null
  // Cells of a spreadsheet row run together ("A1017,4,MagGrid,My second shooter...") or markup: the
  // file was not split the way it was meant to be, and this is not a sentence anyone wrote.
  if (ROW_DEBRIS.test(text) || /<\/?[a-z][^>]*>|[{}]|\\[nrt"]/i.test(text)) return null

  const whole = trimSpan(text)
  if (wordCount(whole) <= maxWords) {
    const check = standaloneProblem(whole, { contextNamesThing })
    return check.problem ? null : { span: whole, whole: true, implied: Boolean(check.implied) }
  }

  // Too long as it stands: look for one complete clause.
  const cuts = []
  let match
  JOINED_CLAUSE.lastIndex = 0
  while ((match = JOINED_CLAUSE.exec(text)) !== null) cuts.push({ at: match.index, next: match.index + match[0].length })
  let best = null
  let bestGrade = 0
  for (const cut of cuts) {
    const pieces = [
      { span: trimSpan(text.slice(0, cut.at)), context: contextNamesThing },
      { span: trimSpan(text.slice(cut.next)), context: false },
    ]
    for (const piece of pieces) {
      const words = wordCount(piece.span)
      if (words < 6 || words > maxWords || !text.includes(piece.span)) continue
      // A second cut inside the piece means it is still two thoughts: keep it only if it is short.
      const check = standaloneProblem(piece.span, { contextNamesThing: piece.context })
      if (check.problem) continue
      // Of the clauses that stand alone, keep the one that makes the better hook.
      const option = { span: piece.span, whole: false, implied: Boolean(check.implied) }
      const grade = quoteQuality(option.span, option).score
      if (!best || grade > bestGrade || (grade === bestGrade && words < wordCount(best.span))) {
        best = option
        bestGrade = grade
      }
    }
  }
  return best
}

/** Kept for callers that only need the words: the standalone span, or '' when there is none. */
export function bestSpan(sentenceText, maxWords = MAX_SPAN_WORDS) {
  const found = standaloneSpan(sentenceText, { maxWords, contextNamesThing: true })
  return found ? found.span : ''
}

const VIVID_PATTERN = /\b(?:like (?:a|an|carrying|having|shooting|using|my|the)|feels? like|look(?:s|ed)? like|as if|as though|style light|kind of light)\b/i
// A small story: something happened, once, at a moment the reader can picture.
const STORY_PATTERN = /\b(?:once|one time|the other day|last (?:week|weekend|month|year|season|saturday|friday|sunday|night)|mid (?:shoot|ceremony|reception|session)|halfway through|in the middle of)\b/i
const SHORT_TIME_PATTERN = /\b(?:a|an|one)\s+(?:second|minute|hour|night|day|weekend|week|month|season|year)\b/i
// A number that carries a fact: the unit follows the number, with at most one word between them.
const NUMBER_FACT_PATTERN = new RegExp(`(?:${NUMBER_WORD_PATTERN.source})\\s+(?:[\\p{L}]+\\s+)?(?:${UNIT_PATTERN.source})`, 'iu')
const CLOCK_TIME_PATTERN = /\b\d{1,2}(?::\d{2})?\s?(?:am|pm)\b/i
const INTRODUCTION_PATTERN = /^(?:i shoot|i photograph|i teach|i am an?|i'm an?|i’m an?|i work|i run|i do|as an?)\b/i
const DENIAL_WORDS = new Set(['nothing', 'nobody', 'none', 'nowhere', 'neither'])
// "Saved my first dance coverage" is a feeling. "Saved me buying two sets" is arithmetic.
const STRONG_FEELING = /\b(?:finally|confident|calm|relief|relieved|saved (?:my|the|our|a|me from)|obsessed|thrilled|proud|fearless|trust|stopped worrying|no stress|stress free|never going back|blown away)\b/i
const CONTRAST_PATTERN = /\b(?:used to|no longer|no more|not anymore|anymore|any more|since i|ever since|instead of|before this|before i|until i|would have|have not|haven't|haven’t|never again|never (?:\w+ ){1,4}again|now i|now my|now the|now it|switched|replaced|for years)\b/i
// Somewhere the reader can stand: "behind the bleachers", "in a conference room".
const PLACE_PATTERN = /\b(?:in|at|behind|under|inside|outside|through|across|near|into|onto|past) (?:a|an|the|my|our|his|her|their) (?:\p{L}+ ){0,2}\p{L}{3,}/iu
// "Fits my two speedlights": a spec sheet talking, with nobody in the sentence.
const FEATURE_OPENER = /^(?:fits|works|comes|holds|does|makes|gives|takes|folds|packs|stays|snaps|attaches|goes|keeps|lets|adds|feels|looks|seems|sets)\b/i
const PEOPLE_LEXICON = compileLexicon([{ key: 'people', words: PEOPLE_WORDS }])

/**
 * Grade a quote from 1 to 10 as hook material, from signals that can be computed: a readable length,
 * a scene, a number, feeling, a turn from the old way, a comparison a reader can picture, what
 * someone else did or said, a result that paid off. None of these depend on the words of any one
 * trade. Stock praise, spec sheet statements and flat lines with no tension score low. Returns the
 * score and the signals behind it.
 */
export function quoteQuality(span, { whole = true, implied = false } = {}) {
  const info = describeSentence(span)
  const words = wordCount(span)
  const signals = {}
  let score = 5

  if (words >= 6 && words <= 14) score += 1
  else if (words >= 15 && words <= 18) score += 0.3
  else if (words >= 19 && words <= 20) score -= 0.3
  else if (words > 20) score -= 1.5
  signals.words = words

  signals.vivid = VIVID_PATTERN.test(span) || EVERYDAY_COMPARISON_PATTERN.test(span) || PICTURE_PATTERN.test(span)
  if (signals.vivid) score += 1

  // Things to picture: places and moments, gear, other people. A word that sits in two lists counts once.
  const pictured = new Set()
  for (const lexicon of [CONCRETE_LEXICON, THING_LEXICON, PEOPLE_LEXICON]) for (const set of matchLexicon(lexicon, info).values()) for (const entry of set) pictured.add(entry)
  signals.people = matchLexicon(PEOPLE_LEXICON, info).has('people')
  signals.concrete = pictured.size
  // No word from the lists, but the sentence still stands somewhere.
  if (signals.concrete === 0 && PLACE_PATTERN.test(span)) signals.concrete = 1
  score += Math.min(signals.concrete, 2) * 0.6
  // Nothing to picture: no place, no moment, no piece of gear, nobody else.
  if (signals.concrete === 0 && !signals.vivid) score -= 0.8

  signals.number = NUMBER_FACT_PATTERN.test(span) || CLOCK_TIME_PATTERN.test(span) || SHORT_TIME_PATTERN.test(span)
  if (signals.number) score += 0.6

  signals.story = STORY_PATTERN.test(span)
  if (signals.story) score += 0.9

  signals.contrast = CONTRAST_PATTERN.test(span) || matchLexicon(CHANGE_LEXICON, info).has('change')
  if (signals.contrast) score += 0.9

  const { neg } = sentiment(info)
  signals.feeling = neg > 0 || STRONG_FEELING.test(span)
  if (signals.feeling) score += 0.6

  // What somebody else did or said because of the pictures, and work that paid off.
  signals.reaction = REACTION_PATTERN.test(span)
  if (signals.reaction) score += 1
  signals.payoff = PAYOFF_PATTERN.test(span)
  if (signals.payoff) score += 0.8

  // A testimonial is a person talking. A line with nobody in it reads as a caption, not a customer,
  // unless it paints a picture or sets a full scene.
  const named = PRODUCT_PATTERN.test(span)
  signals.firstPerson = info.rawTokens.some((t) => FIRST_PERSON.has(t))
  if (signals.firstPerson) score += 0.4
  else if (!signals.vivid && !named && !signals.people) score -= signals.concrete >= 3 && (signals.contrast || signals.story || signals.payoff) ? 1 : 2.2
  if (named) score += 0.2

  const negation = info.rawTokens.some((t) => NEGATIONS.has(t) || DENIAL_WORDS.has(t))
  const turn = signals.vivid || signals.contrast || signals.feeling || signals.number || signals.story || signals.reaction || signals.payoff
  signals.tension = turn || negation
  if (!signals.tension) score -= 1.5
  // "No assistant" on its own is a fact, not a turn.
  else if (!turn) score -= 0.5

  // Saying who you are is not a hook.
  signals.introduction = INTRODUCTION_PATTERN.test(span)
  if (signals.introduction) score -= 1

  // Neither is a line off a spec sheet, or a list of nouns with nobody doing anything.
  signals.feature = FEATURE_OPENER.test(span) && !signals.vivid
  if (signals.feature) score -= 0.8
  signals.fragment = (span.match(/,/g) || []).length >= 2 && !signals.firstPerson && !signals.reaction && !signals.vivid
  if (signals.fragment) score -= 1.5

  signals.cliche = CLICHE_PATTERN.test(span)
  if (signals.cliche) score -= 2.5

  if (whole) score += 0.3
  else score -= 0.4
  if (implied) score -= 0.4
  if (/\?\s*$/.test(span)) score -= 1

  return { score: Math.max(1, Math.min(10, Math.round(score * 10) / 10)), signals }
}

// "Sound familiar?" asks the reader to see themselves in a person, so the quote needs one.
const SPEAKS_FOR_SELF = /\b(?:i|i'm|i’m|i've|i’ve|my|me|we|our)\b/i
const TURNS_BETTER = /\b(?:now|since|finally|anymore|any more|no longer|no more|until)\b/i

/** Nothing below this grade is shown as a review hook. */
export const REVIEW_HOOK_BAR = 7

const KIND_HINTS = {
  testimonial: { format: ['testimonial'], tone: [] },
  pain: { format: ['pain', 'callout'], tone: ['empathetic'] },
  question: { format: ['question'], tone: ['urgent'] },
  claim: { format: ['claim', 'bold'], tone: ['bold'] },
}

/**
 * Turn mined reviews into hooks. Quality beats count:
 *
 * 1. Customer words. Every sentence that can stand alone is graded (quoteQuality) and only those at
 *    or above the bar are used, best first, in quotation marks and word for word. At most two per
 *    review and three per theme. A struggle with the old way may open with "Sound familiar?",
 *    at most twice per run.
 * 2. Theme lines. A line written for a theme is added only when a review backs that exact line
 *    (same subject, same polarity, every concrete noun present), at most one per theme and two per
 *    shape. The backing review is shown as support, not as the source.
 *
 * A review sentence sits under one hook only, so there are never more hooks than distinct quotes.
 * Quotes that assert something on the never claim list are not used as headlines. Complaints about
 * the product are left out unless includeComplaints is set (useful for reviews of someone else's
 * product).
 */
export function buildReviewHooks(mined, taxonomy, { max = 24, perReview = 2, perTheme = 3, bar = REVIEW_HOOK_BAR, includeComplaints = false, against = [] } = {}) {
  const formatFor = {}
  const toneFor = {}
  for (const [kind, hints] of Object.entries(KIND_HINTS)) {
    formatFor[kind] = findEntryByHints(taxonomy.formats, hints.format)
    toneFor[kind] = hints.tone.length ? findEntryByHints(taxonomy.tones, hints.tone) : ''
  }
  const themes = mined.themes || []
  const themeById = new Map(themes.map((t) => [t.id, t]))
  const skippedThemes = includeComplaints ? 0 : themes.filter((t) => t.complaintLed).length

  const isPraise = (s) => !s.complaint && (s.polarity === 'positive' || (s.polarity === 'neutral' && !s.pain))
  // With complaints switched on, a struggle is a real complaint: a pain from an unhappy review or a
  // Cons box. A sentence from a happy review that merely holds a negative word is not one.
  const isStruggle = (s) => s.oldWay || (includeComplaints && s.complaint)
  const libraryDeduper = createDeduper()
  for (const hook of against) libraryDeduper.add(typeof hook === 'string' ? hook : hook.text)

  const draft = (kind, shape, text, sentence, theme, quality) => ({
    text,
    source: 'review',
    kind,
    shape,
    quality,
    personas: sentence.personas || [],
    angle: theme?.angle || '',
    painPoint: theme?.painPoint || '',
    format: formatFor[shape === 'quote' ? 'testimonial' : shape === 'soundFamiliar' ? 'pain' : shape] || '',
    tone: toneFor[shape === 'quote' ? 'testimonial' : shape === 'soundFamiliar' ? 'pain' : shape] || '',
    product: sentence.product || '',
    // Customer words always need the real review behind them before they run.
    needsProof: kind === 'customerWords' || Boolean(theme?.needsProof) || /\d/.test(text),
    score: null,
    quote: sentence.text,
    theme: theme?.label || '',
    themeId: theme?.id || '',
    reviewId: sentence.reviewId,
    rating: sentence.rating,
  })

  // 1. Grade every sentence that could be quoted.
  let belowBar = 0
  let neverClaimSkipped = 0
  let duplicatesRemoved = 0
  const graded = []
  for (const sentence of mined.candidates || []) {
    if (sentence.damaged) continue
    const struggle = isStruggle(sentence)
    if (!struggle && !isPraise(sentence)) continue
    const theme = themeById.get(sentence.primaryTheme)
    if (theme && theme.complaintLed && !includeComplaints && !struggle) continue
    const found = standaloneSpan(sentence.text, { contextNamesThing: sentence.contextNamesThing })
    if (!found) continue
    // "They fell apart in a season" is about the old gear, but with nothing named an ad reader would
    // take "they" for the product. A leaning "it" is only safe on praise.
    if (found.implied && (struggle || sentence.polarity === 'negative')) continue
    if (assertsNeverClaim(found.span)) {
      neverClaimSkipped += 1
      continue
    }
    const quality = quoteQuality(found.span, found).score
    if (quality < bar) {
      belowBar += 1
      continue
    }
    graded.push({ sentence, span: found.span, whole: found.whole, struggle, theme, quality })
  }
  graded.sort((a, b) => b.quality - a.quality || a.sentence.reviewId - b.sentence.reviewId)

  // 2. Take the best, with limits per review and per theme so one voice or topic cannot fill the list.
  // A few places are kept for written lines when the reviews can back any.
  const backable = themes.filter((t) => !t.catchAll && (includeComplaints || !t.complaintLed) && (t.support || []).length > 0).length
  const reserved = Math.min(4, backable, Math.floor(max / 4))
  const usedSentences = new Set()
  const perReviewCount = new Map()
  const perThemeCount = new Map()
  const spanDeduper = createDeduper()
  const customer = []
  let familiar = 0
  for (const item of graded) {
    if (customer.length >= max - reserved) break
    const { sentence } = item
    const themeKey = sentence.primaryTheme
    if ((perReviewCount.get(sentence.reviewId) || 0) >= perReview) continue
    if (themeKey && (perThemeCount.get(themeKey) || 0) >= perTheme) continue
    // The closing period is only added when the span is the end of the sentence, so the words inside
    // the quotation marks are still an exact slice of the review.
    const closed = /[.!]$/.test(item.span) ? item.span : `${item.span}.`
    const quoted = sentence.text.includes(closed) ? `"${closed}"` : `"${item.span}"`
    // "Sound familiar?" only fits a pure struggle: no turn for the better inside the quote.
    const asFamiliar = item.struggle && item.whole && familiar < 2 && !TURNS_BETTER.test(item.span) && SPEAKS_FOR_SELF.test(item.span)
    const exact = asFamiliar ? `Sound familiar? ${quoted}` : quoted
    if (spanDeduper.find(item.span) || libraryDeduper.find(item.span) || libraryDeduper.find(exact)) {
      duplicatesRemoved += 1
      continue
    }
    spanDeduper.add(item.span)
    if (asFamiliar) familiar += 1
    customer.push(draft('customerWords', asFamiliar ? 'soundFamiliar' : 'quote', exact, sentence, item.theme, item.quality))
    usedSentences.add(sentence)
    perReviewCount.set(sentence.reviewId, (perReviewCount.get(sentence.reviewId) || 0) + 1)
    if (themeKey) perThemeCount.set(themeKey, (perThemeCount.get(themeKey) || 0) + 1)
  }

  // 3. Written lines, each above a review that backs it.
  const lineOptions = []
  for (const theme of themes) {
    if (theme.catchAll || (theme.complaintLed && !includeComplaints)) continue
    for (const entry of theme.support || []) {
      if (assertsNeverClaim(entry.line.text)) continue
      if (libraryDeduper.find(entry.line.text)) {
        duplicatesRemoved += 1
        continue
      }
      const fits = (s) => {
        if (s.damaged) return false
        if (entry.line.needs === 'struggle') return isStruggle(s)
        if (entry.line.needs === 'praise') return isPraise(s) && !s.oldWay
        return !s.complaint || includeComplaints
      }
      const backers = entry.quotes.filter(fits)
      if (backers.length === 0) continue
      lineOptions.push({ theme, line: entry.line, backers, reviews: new Set(backers.map((s) => s.reviewId)).size })
    }
  }
  lineOptions.sort((a, b) => b.reviews - a.reviews || b.backers.length - a.backers.length)
  const lines = []
  const perShape = new Map()
  const themesWithLine = new Set()
  const maxLines = Math.min(4, Math.max(2, Math.ceil(customer.length / 3)), Math.max(0, max - customer.length))
  for (const option of lineOptions) {
    if (lines.length >= maxLines) break
    if (themesWithLine.has(option.theme.id) || (perShape.get(option.line.kind) || 0) >= 2) continue
    const sentence = option.backers.find((s) => !usedSentences.has(s) && (perReviewCount.get(s.reviewId) || 0) < perReview)
    if (!sentence) continue
    lines.push(draft('themeLine', option.line.kind, option.line.text, sentence, option.theme, null))
    usedSentences.add(sentence)
    themesWithLine.add(option.theme.id)
    perShape.set(option.line.kind, (perShape.get(option.line.kind) || 0) + 1)
    perReviewCount.set(sentence.reviewId, (perReviewCount.get(sentence.reviewId) || 0) + 1)
  }

  // 4. Customer words lead; a written line follows every third quote.
  const ordered = []
  let nextLine = 0
  customer.forEach((hook, i) => {
    ordered.push(hook)
    if ((i + 1) % 3 === 0 && nextLine < lines.length) ordered.push(lines[nextLine++])
  })
  while (nextLine < lines.length) ordered.push(lines[nextLine++])
  // Places kept for written lines that found no backing go back to the next best customer words.
  if (ordered.length < max) {
    for (const item of graded) {
      if (ordered.length >= max) break
      const { sentence } = item
      if (usedSentences.has(sentence)) continue
      if ((perReviewCount.get(sentence.reviewId) || 0) >= perReview) continue
      if (sentence.primaryTheme && (perThemeCount.get(sentence.primaryTheme) || 0) >= perTheme) continue
      if (spanDeduper.find(item.span) || libraryDeduper.find(item.span)) continue
      spanDeduper.add(item.span)
      const closed = /[.!]$/.test(item.span) ? item.span : `${item.span}.`
      ordered.push(draft('customerWords', 'quote', sentence.text.includes(closed) ? `"${closed}"` : `"${item.span}"`, sentence, item.theme, item.quality))
      usedSentences.add(sentence)
      perReviewCount.set(sentence.reviewId, (perReviewCount.get(sentence.reviewId) || 0) + 1)
      if (sentence.primaryTheme) perThemeCount.set(sentence.primaryTheme, (perThemeCount.get(sentence.primaryTheme) || 0) + 1)
    }
  }

  const { hooks, removed } = dedupeHooks(ordered, { against })
  duplicatesRemoved += removed.filter((r) => r.kind !== 'empty').length
  const capped = hooks.slice(0, max).map((hook, i) => ({ ...hook, id: `review-${i + 1}`, text: capitalize(hook.text) }))
  return {
    hooks: capped,
    duplicatesRemoved,
    skippedThemes,
    belowBar,
    neverClaimSkipped,
    customerWords: capped.filter((h) => h.kind === 'customerWords').length,
    themeLines: capped.filter((h) => h.kind === 'themeLine').length,
  }
}

/** The quotes sent to Claude for sharpening: the strongest few per theme, numbered. */
export function quotesForSharpening(mined, { themes = 8, perTheme = 2 } = {}) {
  const out = []
  for (const theme of (mined.themes || []).filter((t) => !t.complaintLed).slice(0, themes)) {
    for (const quote of theme.quotes.filter((q) => !q.complaint && !q.damaged && !assertsNeverClaim(q.text)).slice(0, perTheme)) {
      out.push({ index: out.length, text: quote.text, theme, quote })
    }
  }
  return out
}
