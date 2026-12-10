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
} from './reviewLexicon.js'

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
  const ratingCol = bestColumn(columns, 'ratingScore', 'ratingEligible', [textCol.index])
  const productCol = bestColumn(columns, 'productScore', 'productEligible', [textCol.index, ratingCol ? ratingCol.index : -1])
  return {
    text: textCol.index,
    rating: ratingCol ? ratingCol.index : -1,
    product: productCol ? productCol.index : -1,
    columns,
    confidence,
    error: '',
  }
}

/** Build review records from table rows using a column mapping. Blank and repeated texts are skipped. */
export function extractReviews(table, mapping) {
  const reviews = []
  const seen = new Set()
  let empty = 0
  let repeated = 0
  if (!table || mapping.text < 0) return { reviews, empty, repeated }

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
    const text = String(row[mapping.text] ?? '').trim()
    if (!text) {
      empty += 1
      return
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
    reviews.push({
      id: reviews.length,
      row: rowIndex,
      text,
      rating: rawRating === null ? null : rawRating / scale,
      product: mapping.product >= 0 ? String(row[mapping.product] ?? '').trim() : '',
    })
  })
  return { reviews, empty, repeated }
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

/** Positive and negative word counts with simple negation handling ("no more fumbling" counts as a win). */
function sentiment(info) {
  let pos = 0
  let neg = 0
  let painMention = false
  const negatedAt = (i) => {
    for (let k = Math.max(0, i - 4); k < i; k++) if (NEGATIONS.has(info.rawTokens[k])) return true
    return false
  }
  const seen = new Set()
  for (let i = 0; i < info.tokens.length; i++) {
    const found = SENTIMENT_LEXICON.tokens.get(info.tokens[i]) || []
    const prefixHits = SENTIMENT_LEXICON.prefixes.filter((p) => info.rawTokens[i].startsWith(p.prefix))
    for (const f of [...found, ...prefixHits]) {
      if (seen.has(f.entry)) continue
      seen.add(f.entry)
      const negated = negatedAt(i)
      if (f.key === 'neg') painMention = true
      if ((f.key === 'pos') !== negated) pos += 1
      else neg += 1
    }
  }
  for (const p of SENTIMENT_LEXICON.phrases) {
    if (!info.norm.includes(p.phrase) || seen.has(p.entry)) continue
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
    if (score >= 3 && ranked > bestScore) {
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
    templates: concept.templates || {},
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
      templates: {},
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

function findEmotionPhrases(info) {
  // Longest phrases first, and do not count a short phrase inside a longer one twice.
  const found = []
  let remaining = info.norm
  for (const phrase of EMOTION_PHRASES_SORTED) {
    const needle = ` ${phrase.norm} `
    let at = remaining.indexOf(needle)
    while (at !== -1) {
      const before = remaining.slice(0, at).trim().split(' ').pop()
      const withIntensifier = before && INTENSIFIERS.has(before) ? `${before} ${phrase.norm}` : phrase.norm
      found.push(withIntensifier)
      remaining = `${remaining.slice(0, at)} ${'_'.repeat(phrase.norm.length)} ${remaining.slice(at + needle.length)}`
      at = remaining.indexOf(needle)
    }
  }
  return found
}

const EMOTION_PHRASES_SORTED = [...new Set(EMOTION_PHRASES.map((p) => normalizeText(p)))]
  .map((norm) => ({ norm }))
  .sort((a, b) => b.norm.length - a.norm.length)

const NEGATIVE_PHRASE = compileLexicon([{ key: 'neg', words: NEGATIVE_WORDS }])

function phrasePolarity(phrase) {
  const info = describeSentence(phrase)
  return matchLexicon(NEGATIVE_PHRASE, info).has('neg') ? 'negative' : 'positive'
}

/**
 * Incremental miner so the UI can feed thousands of reviews in chunks without blocking.
 * Call add(review) for each review, then finish().
 */
export function createMiner(taxonomy, { quotesPerTheme = 6 } = {}) {
  const definitions = buildThemeDefinitions(taxonomy)
  const themeLexicon = compileLexicon(definitions.map((d) => ({ key: d.id, words: d.words })))
  const personaLexicon = buildPersonaMatcher(taxonomy)

  const themeData = new Map(definitions.map((d) => [d.id, { def: d, sentences: [], reviewIds: new Set(), positive: 0, negative: 0, complaints: 0 }]))
  const unassigned = []
  const allSentences = []
  const phraseCounts = new Map()
  const productCounts = new Map()
  const reviews = []
  let ratingSum = 0
  let ratingCount = 0
  let voiceCount = 0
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
    for (const piece of splitSentences(review.text)) {
      const scored = scoreSentence(piece.text, { rating: review.rating })
      if (scored.features.firstPerson || scored.features.emotion > 0) hasVoice = true
      if (scored.polarity === 'positive') pos += 1
      if (scored.polarity === 'negative') neg += 1

      for (const phrase of findEmotionPhrases(scored.info)) {
        phraseCounts.set(phrase, (phraseCounts.get(phrase) || 0) + 1)
      }

      const hits = matchLexicon(themeLexicon, scored.info)
      const ranked = [...hits.entries()].sort((a, b) => b[1].size - a[1].size)
      const themeIds = ranked.map(([id]) => id)
      // How strongly the sentence belongs to each theme: the number of distinct theme words it uses.
      const themeHits = Object.fromEntries(ranked.map(([id, set]) => [id, set.size]))
      const topHits = ranked.length ? ranked[0][1].size : 0
      const hurts = scored.pain || scored.polarity === 'negative'
      const happyReview = review.rating == null || review.rating >= 4
      // Pain told in the past tense inside a happy review is the old way of working: hook material.
      const oldWay = scored.polarity === 'negative' && happyReview && (scored.features.change || OLD_WAY_PATTERN.test(piece.text))
      const sentence = {
        text: piece.text,
        score: scored.score,
        polarity: scored.polarity,
        pain: hurts,
        oldWay,
        // A complaint is a pain voiced in an unhappy review (or, with no rating, any pain that is not
        // about the old way), so it is probably about this product.
        complaint: hurts && !oldWay && (review.rating != null ? review.rating <= 3 : scored.polarity === 'negative'),
        words: scored.features.words,
        reviewId: review.id,
        rating: review.rating ?? null,
        product: detectProduct(review, piece.text),
        personas,
        themeIds,
        themeHits,
        topHits,
        primaryTheme: themeIds[0] || '',
      }
      allSentences.push(sentence)
      if (themeIds.length === 0) {
        if (sentence.words >= 4) unassigned.push({ sentence, info: scored.info })
      }
      for (const id of themeIds) {
        const data = themeData.get(id)
        data.sentences.push(sentence)
        data.reviewIds.add(review.id)
        if (sentence.polarity === 'positive') data.positive += 1
        if (sentence.polarity === 'negative') data.negative += 1
        if (sentence.complaint) data.complaints += 1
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
    return sentence.score + (hits >= sentence.topHits ? 1 : -1) + Math.min(hits - 1, 2) * 1.5
  }

  function pickQuotes(sentences, limit, { filter, themeId = '' } = {}) {
    const pool = (filter ? sentences.filter(filter) : sentences)
      .filter((s) => s.words >= 4 && s.words <= 40)
      .slice()
      .sort((a, b) => rankInTheme(b, themeId) - rankInTheme(a, themeId) || a.reviewId - b.reviewId)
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
    for (const { sentence, info } of unassigned) {
      const content = info.rawTokens.filter((t) => t.length >= 4 && !STOPWORDS.has(t) && !GENERIC_WORDS.has(t) && !/^\d+$/.test(t)).map(stem)
      const terms = new Set(content)
      for (let i = 0; i < content.length - 1; i++) terms.add(`${content[i]} ${content[i + 1]}`)
      bySentence.set(sentence, terms)
      for (const term of terms) {
        if (!docFreq.has(term)) docFreq.set(term, new Set())
        docFreq.get(term).add(sentence.reviewId)
      }
    }
    const minReviews = Math.max(3, Math.ceil(reviews.length * 0.02))
    const ranked = [...docFreq.entries()]
      .filter(([, ids]) => ids.size >= minReviews)
      // Bigrams are more specific, so give them a small boost.
      .sort((a, b) => b[1].size * (b[0].includes(' ') ? 1.4 : 1) - a[1].size * (a[0].includes(' ') ? 1.4 : 1))
    const themes = []
    const usedWords = new Set()
    for (const [term, ids] of ranked) {
      if (themes.length >= 4) break
      const parts = term.split(' ')
      if (parts.some((p) => usedWords.has(p))) continue
      parts.forEach((p) => usedWords.add(p))
      const sentences = unassigned.filter(({ sentence }) => bySentence.get(sentence).has(term)).map((u) => u.sentence)
      themes.push({
        def: { id: `other:${term}`, label: `Also mentioned: ${term}`, term, templates: {}, needsProof: false, angle: '', painPoint: '', catchAll: true },
        sentences,
        reviewIds: ids,
        positive: sentences.filter((s) => s.polarity === 'positive').length,
        negative: sentences.filter((s) => s.polarity === 'negative').length,
        complaints: sentences.filter((s) => s.complaint).length,
      })
    }
    return themes
  }

  function finish() {
    const allThemeData = [...themeData.values(), ...catchAllThemes()].filter((t) => t.reviewIds.size > 0)
    const themes = allThemeData
      .map((t) => {
        for (const s of t.sentences) if (t.def.catchAll && !s.primaryTheme) s.primaryTheme = t.def.id
        return {
          id: t.def.id,
          label: t.def.label,
          angle: t.def.angle,
          painPoint: t.def.painPoint,
          catchAll: t.def.catchAll,
          term: t.def.term || '',
          templates: t.def.templates,
          needsProof: t.def.needsProof,
          reviewCount: t.reviewIds.size,
          mentions: t.sentences.length,
          positive: t.positive,
          negative: t.negative,
          complaints: t.complaints,
          // Mostly complaints about the product itself: worth reading, not worth turning into hooks.
          complaintLed: t.complaints > 0 && t.complaints >= t.sentences.length / 2,
          quotes: pickQuotes(t.sentences, quotesPerTheme, { themeId: t.def.catchAll ? '' : t.def.id }),
          painQuotes: pickQuotes(t.sentences, 3, { filter: (s) => s.pain, themeId: t.def.catchAll ? '' : t.def.id }),
          struggleQuotes: pickQuotes(t.sentences, 3, { filter: (s) => s.oldWay, themeId: t.def.catchAll ? '' : t.def.id }),
        }
      })
      .filter((t) => t.quotes.length > 0)
      .sort((a, b) => Number(a.catchAll) - Number(b.catchAll) || b.reviewCount - a.reviewCount || b.mentions - a.mentions)

    const painPoints = themes
      .filter((t) => t.painQuotes.length > 0 && t.negative > 0)
      .map((t) => ({ themeId: t.id, label: t.label, painPoint: t.painPoint, count: t.negative, quotes: t.painQuotes }))
      .sort((a, b) => b.count - a.count)

    const phrases = [...phraseCounts.entries()]
      .map(([phrase, count]) => ({ phrase, count, polarity: phrasePolarity(phrase) }))
      .sort((a, b) => b.count - a.count || a.phrase.localeCompare(b.phrase))
      .slice(0, 16)

    const quotes = pickQuotes(allSentences, 12)
    const products = [...productCounts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count)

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
      },
      themes,
      painPoints,
      phrases,
      quotes,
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

/** Same as mineReviews, but yields to the event loop between chunks so the page stays responsive. */
export async function mineReviewsAsync(reviews, taxonomy, { chunkSize = 400, onProgress, ...options } = {}) {
  const miner = createMiner(taxonomy, options)
  for (let i = 0; i < reviews.length; i++) {
    miner.add(reviews[i])
    if ((i + 1) % chunkSize === 0) {
      if (onProgress) onProgress((i + 1) / reviews.length)
      await new Promise((resolve) => setTimeout(resolve, 0))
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

function trimSpan(text) {
  return text.replace(/^[\s,;:\-(]+/, '').replace(/[\s,;:\-(]+$/, '')
}

/**
 * The part of a sentence to put in quotation marks: the whole sentence when it is short,
 * otherwise the strongest clause. Always an exact slice of the sentence, never reworded.
 * Returns '' when nothing usable exists (for example the sentence itself contains quote marks).
 */
export function bestSpan(sentenceText, maxWords = 16) {
  const text = String(sentenceText ?? '').trim()
  if (!text || /["“”]/.test(text) || hasDash(text)) return ''
  const whole = trimSpan(text)
  if (wordCount(whole) <= maxWords && wordCount(whole) >= 3) return whole

  // Clause boundaries: punctuation or a joining word.
  const boundaries = [0]
  const pattern = /[,;:]\s+|\s+(?=(?:but|because|which|while|although|though)\s)/gi
  let match
  while ((match = pattern.exec(text)) !== null) boundaries.push(match.index + match[0].length)
  boundaries.push(text.length)

  let best = ''
  let bestScore = -Infinity
  for (let a = 0; a < boundaries.length - 1; a++) {
    for (let b = a + 1; b < Math.min(boundaries.length, a + 4); b++) {
      const candidate = trimSpan(text.slice(boundaries[a], boundaries[b]))
      const words = wordCount(candidate)
      if (words < 4 || words > maxWords) continue
      if (!text.includes(candidate)) continue
      const startsWithJoiner = /^(?:but|because|so|and|which|when|while|although|though)\b/i.test(candidate)
      const score = scoreSentence(candidate).score + (a === 0 ? 0.5 : 0) - (startsWithJoiner ? 1.5 : 0)
      if (score > bestScore) {
        bestScore = score
        best = candidate
      }
    }
  }
  if (best) return best
  if (wordCount(whole) <= 20) return whole
  return ''
}

const KIND_HINTS = {
  testimonial: { format: ['testimonial'], tone: [] },
  pain: { format: ['pain', 'callout'], tone: ['empathetic'] },
  question: { format: ['question'], tone: ['urgent'] },
  beforeAfter: { format: ['versus', 'vs', 'them', 'us'], tone: ['bold'] },
  claim: { format: ['claim', 'bold'], tone: ['bold'] },
  customerWords: { format: ['curiosity', 'gap'], tone: ['witty'] },
  story: { format: ['story', 'opener'], tone: ['empathetic'] },
}

/**
 * Turn mined themes into hooks. Every hook carries the original quote it came from, word for word.
 * Anything placed inside quotation marks is an exact slice of that quote.
 *
 * Themes that are mostly complaints about the product are skipped unless includeComplaints is set
 * (useful when the file holds reviews of somebody else's product).
 */
export function buildReviewHooks(mined, taxonomy, { perTheme = 3, max = 40, maxThemes = 14, includeComplaints = false, against = [] } = {}) {
  const formatFor = {}
  const toneFor = {}
  for (const [kind, hints] of Object.entries(KIND_HINTS)) {
    formatFor[kind] = findEntryByHints(taxonomy.formats, hints.format)
    toneFor[kind] = hints.tone.length ? findEntryByHints(taxonomy.tones, hints.tone) : ''
  }

  const usedQuotes = new Set()
  const draft = (theme, kind, text, quote) => {
    if (!text || !quote || hasDash(text)) return null
    return {
      text,
      source: 'review',
      kind,
      personas: quote.personas || [],
      angle: theme.angle || '',
      painPoint: theme.painPoint || '',
      format: formatFor[kind] || '',
      tone: toneFor[kind] || '',
      product: quote.product || '',
      needsProof: kind === 'testimonial' || kind === 'customerWords' || kind === 'story' || Boolean(theme.needsProof) || /\d/.test(text),
      score: null,
      quote: quote.text,
      theme: theme.label,
      themeId: theme.id,
      reviewId: quote.reviewId,
      rating: quote.rating,
    }
  }

  const allThemes = mined.themes || []
  const usable = allThemes.filter((t) => includeComplaints || !t.complaintLed)
  const skippedThemes = allThemes.length - usable.length
  const themes = usable.slice(0, maxThemes)
  const groups = []

  themes.forEach((theme, themeIndex) => {
    const allowed = (q) => includeComplaints || !q.complaint
    const positives = theme.quotes.filter((q) => q.polarity !== 'negative' && allowed(q))
    const struggles = (includeComplaints ? theme.painQuotes : theme.struggleQuotes || []).filter(allowed)
    const fresh = (list) => list.find((q) => !usedQuotes.has(q)) || list[0]
    const made = []
    const tryMake = (kind, text, quote) => {
      if (made.length >= perTheme) return
      const hook = draft(theme, kind, text, quote)
      if (!hook) return
      made.push(hook)
      usedQuotes.add(quote)
    }

    // 1. The customer's own words.
    const praise = positives.find((q) => !usedQuotes.has(q) && bestSpan(q.text)) || positives.find((q) => bestSpan(q.text))
    if (praise) tryMake('testimonial', `"${bestSpan(praise.text)}"`, praise)

    // 2. Pain call out: a written line for the theme, or the struggle exactly as a customer told it.
    const struggle = fresh(struggles)
    const painTemplate = theme.templates.pain?.[0]
    const struggleSpan = struggle ? bestSpan(struggle.text) : ''
    if (struggleSpan && (!painTemplate || themeIndex % 2 === 1)) tryMake('pain', `Sound familiar? "${struggleSpan}"`, struggle)
    else if (painTemplate) tryMake('pain', painTemplate, struggle || fresh(positives))

    // 3. One more shape, rotated per theme so the set is varied.
    const rotation = ['question', 'beforeAfter', 'claim']
    for (let step = 0; step < rotation.length && made.length < perTheme; step++) {
      const kind = rotation[(themeIndex + step) % rotation.length]
      const template = theme.templates[kind]?.[0]
      if (!template) continue
      tryMake(kind, template, kind === 'question' && struggles.length ? fresh(struggles) : fresh(positives))
    }

    // 4. Themes with no written lines lean on the quotes themselves.
    const second = positives.find((q) => q !== praise && bestSpan(q.text, 12))
    if (second) tryMake('story', `One photographer put it this way: "${bestSpan(second.text, 12)}"`, second)

    // Start each theme on a different shape so the first screen is a mix.
    const shift = made.length ? themeIndex % made.length : 0
    groups.push([...made.slice(shift), ...made.slice(0, shift)])
  })

  // Emotional phrases that keep coming up, quoted exactly as a customer wrote them.
  const phraseHooks = []
  for (const phrase of (mined.phrases || []).filter((p) => p.count >= 2 && p.polarity === 'positive' && p.phrase.includes(' '))) {
    if (phraseHooks.length >= 3) break
    for (const theme of themes) {
      const quote = theme.quotes.find((q) => !q.complaint && q.text.toLowerCase().includes(phrase.phrase))
      if (!quote) continue
      const at = quote.text.toLowerCase().indexOf(phrase.phrase)
      const exact = quote.text.slice(at, at + phrase.phrase.length)
      if (!exact || hasDash(exact) || /["“”]/.test(exact)) continue
      const hook = draft(theme, 'customerWords', `Why photographers say "${exact}" about ${quote.product || 'their flash modifier'}`, quote)
      if (hook) phraseHooks.push(hook)
      break
    }
  }
  if (phraseHooks.length) groups.splice(Math.min(groups.length, 2), 0, phraseHooks)

  // Interleave themes so the first screen is not all one theme, then dedupe and cap.
  const interleaved = []
  for (let round = 0; groups.some((g) => g.length > round); round++) {
    for (const group of groups) if (group.length > round) interleaved.push(group[round])
  }
  const { hooks, removed } = dedupeHooks(interleaved, { against })
  const capped = hooks.slice(0, max).map((hook, i) => ({ ...hook, id: `review-${i + 1}`, text: capitalize(hook.text) }))
  return { hooks: capped, duplicatesRemoved: removed.filter((r) => r.kind !== 'empty').length, skippedThemes }
}

/** The quotes sent to Claude for sharpening: the strongest few per theme, numbered. */
export function quotesForSharpening(mined, { themes = 8, perTheme = 2 } = {}) {
  const out = []
  for (const theme of (mined.themes || []).filter((t) => !t.complaintLed).slice(0, themes)) {
    for (const quote of theme.quotes.filter((q) => !q.complaint).slice(0, perTheme)) {
      out.push({ index: out.length, text: quote.text, theme, quote })
    }
  }
  return out
}
