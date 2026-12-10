// A small CSV reader and writer. No dependencies, runs under Node and the browser.
//
// Reader: BOM, quoted fields with embedded delimiters, quotes and newlines, CRLF / LF / CR line
// endings, comma / semicolon / tab / pipe delimiters (auto detected), blank rows, ragged rows,
// quotes that were never closed, title rows above the table, and header rows of any length.
// Writer: RFC 4180 quoting plus a guard against spreadsheet formula injection.

const CANDIDATE_DELIMITERS = [',', ';', '\t', '|']

export function stripBom(text) {
  const s = String(text ?? '')
  return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s
}

/**
 * Guess the delimiter by counting candidates outside quotes on the first records.
 * The winner is the candidate that shows up on the most lines with the most consistent count.
 */
export function detectDelimiter(text, sampleLines = 25) {
  // Returns '' when the file is a single column of text.
  const s = stripBom(text)
  const counts = CANDIDATE_DELIMITERS.map(() => [])
  let current = CANDIDATE_DELIMITERS.map(() => 0)
  let inQuotes = false
  let lineHasContent = false
  let lines = 0

  const endLine = () => {
    if (lineHasContent) {
      current.forEach((n, i) => counts[i].push(n))
      lines += 1
    }
    current = CANDIDATE_DELIMITERS.map(() => 0)
    lineHasContent = false
  }

  for (let i = 0; i < s.length && lines < sampleLines; i++) {
    const ch = s[i]
    if (ch === '"') {
      inQuotes = !inQuotes
      lineHasContent = true
    } else if (!inQuotes && (ch === '\n' || ch === '\r')) {
      if (ch === '\r' && s[i + 1] === '\n') i += 1
      endLine()
    } else {
      if (!inQuotes) {
        const idx = CANDIDATE_DELIMITERS.indexOf(ch)
        if (idx !== -1) current[idx] += 1
      }
      if (ch !== ' ') lineHasContent = true
    }
  }
  if (lines < sampleLines) endLine()

  let best = ','
  let bestScore = 0
  let bestIndex = -1
  CANDIDATE_DELIMITERS.forEach((delim, i) => {
    const perLine = counts[i]
    const withDelim = perLine.filter((n) => n > 0)
    if (withDelim.length === 0) return
    // Most common non zero count, and how many lines agree with it.
    const freq = new Map()
    for (const n of withDelim) freq.set(n, (freq.get(n) || 0) + 1)
    let modal = 0
    let agree = 0
    for (const [n, f] of freq) {
      if (f > agree || (f === agree && n > modal)) {
        modal = n
        agree = f
      }
    }
    // Agreement across lines matters most, then coverage, then how many columns it produces.
    const score = (agree / perLine.length) * 100 + (withDelim.length / perLine.length) * 10 + Math.min(modal, 9)
    if (score > bestScore) {
      bestScore = score
      best = delim
      bestIndex = i
    }
  })
  // One column of free text: the header line has no delimiter at all, while the commas in the
  // sentences below it come and go. Splitting on them would shred the text, so do not split.
  if (bestIndex !== -1 && counts[bestIndex].length > 1 && counts[bestIndex][0] === 0) return ''
  return best
}

/** A quoted cell that swallows more line breaks than this is treated as a quote that was never closed. */
export const MAX_QUOTED_LINE_BREAKS = 60

function createParseState(delim) {
  return {
    delim,
    i: 0,
    rows: [],
    row: [],
    field: '',
    inQuotes: false,
    fieldWasQuoted: false,
    afterClosingQuote: false,
    quoteOpenAt: -1,
    quoteLineBreaks: 0,
    rowStart: 0,
    // Opening quotes that were never closed: their cell ends at the end of the line instead.
    closeAtLineEnd: new Set(),
    unterminatedQuotes: 0,
  }
}

function pushField(st) {
  st.row.push(st.fieldWasQuoted ? st.field : st.field.trim())
  st.field = ''
  st.fieldWasQuoted = false
  st.afterClosingQuote = false
}

function pushRow(st, nextStart) {
  pushField(st)
  if (st.row.some((cell) => cell.trim() !== '')) st.rows.push(st.row)
  st.row = []
  st.rowStart = nextStart
  st.rowsAtRowStart = st.rows.length
}

/** Go back to the start of the current record and read it again with the open quote ending at the line end. */
function recoverOpenQuote(st) {
  st.closeAtLineEnd.add(st.quoteOpenAt)
  st.unterminatedQuotes += 1
  st.rows.length = st.rowsAtRowStart ?? 0
  st.row = []
  st.field = ''
  st.inQuotes = false
  st.fieldWasQuoted = false
  st.afterClosingQuote = false
  st.quoteLineBreaks = 0
  st.i = st.rowStart
}

/** Advance the state machine up to `end` (exclusive). Returns when the range is consumed. */
function parseRange(st, s, end) {
  const delim = st.delim
  while (st.i < end) {
    const i = st.i
    const ch = s[i]
    if (st.inQuotes) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          st.field += '"'
          st.i = i + 2
          continue
        }
        // A closing quote is followed by a delimiter, a line end or the end of the file. If this
        // one runs straight into more text after the cell already crossed a line break, it is the
        // opening quote of a later cell and the one we are in was never closed.
        const after = s[i + 1]
        if (st.quoteLineBreaks > 0 && after !== undefined && after !== delim && after !== '\n' && after !== '\r' && after !== ' ' && after !== '\t') {
          recoverOpenQuote(st)
          continue
        }
        st.inQuotes = false
        st.afterClosingQuote = true
      } else if (ch === '\n' || ch === '\r') {
        const next = ch === '\r' && s[i + 1] === '\n' ? i + 2 : i + 1
        if (st.closeAtLineEnd.has(st.quoteOpenAt)) {
          st.inQuotes = false
          st.i = next
          pushRow(st, next)
          continue
        }
        st.quoteLineBreaks += 1
        if (st.quoteLineBreaks > MAX_QUOTED_LINE_BREAKS) {
          recoverOpenQuote(st)
          continue
        }
        st.field += ch
      } else {
        st.field += ch
      }
      st.i = i + 1
      continue
    }
    if (ch === '"' && !st.afterClosingQuote && st.field.trim() === '') {
      // Opening quote at the start of a field (leading spaces are ignored).
      st.inQuotes = true
      st.fieldWasQuoted = true
      st.field = ''
      st.quoteOpenAt = i
      st.quoteLineBreaks = 0
    } else if (ch === delim) {
      pushField(st)
    } else if (ch === '\n' || ch === '\r') {
      const next = ch === '\r' && s[i + 1] === '\n' ? i + 2 : i + 1
      st.i = next
      pushRow(st, next)
      continue
    } else if (st.afterClosingQuote && (ch === ' ' || ch === '\t')) {
      // Ignore padding between a closing quote and the next delimiter.
    } else {
      // Includes stray quotes in the middle of an unquoted field: keep them as typed.
      st.field += ch
    }
    st.i = i + 1
  }
}

function finishParse(st, s) {
  // A quote still open at the end of the file was never closed: reread from the start of its record.
  let guard = 0
  while (st.inQuotes && guard < 10000) {
    guard += 1
    recoverOpenQuote(st)
    parseRange(st, s, s.length)
  }
  // Last record when the file does not end with a newline.
  if (st.field !== '' || st.row.length > 0 || st.fieldWasQuoted) pushRow(st, s.length)
  return { rows: st.rows, delimiter: st.delim, unterminatedQuotes: st.unterminatedQuotes }
}

/**
 * Parse CSV text into an array of rows (arrays of strings).
 * Rows where every cell is blank are dropped. Returns the delimiter that was used, and how many
 * quotes were opened and never closed (each one is ended at its line end so one typo cannot
 * swallow the rest of the file).
 */
export function parseCsv(text, { delimiter } = {}) {
  const s = stripBom(text)
  const st = createParseState(delimiter ?? detectDelimiter(s))
  parseRange(st, s, s.length)
  return finishParse(st, s)
}

/** Same result as parseCsv, but hands control back to the page between slices of a large file. */
export async function parseCsvAsync(text, { delimiter, sliceChars = 1_000_000, pause } = {}) {
  const s = stripBom(text)
  const st = createParseState(delimiter ?? detectDelimiter(s))
  const rest = pause || (() => new Promise((resolve) => setTimeout(resolve, 0)))
  let target = 0
  while (st.i < s.length) {
    // A recovery can move the cursor back, so the target only ever grows.
    target = Math.min(s.length, Math.max(target, st.i) + sliceChars)
    parseRange(st, s, target)
    if (st.i < s.length) await rest()
  }
  return finishParse(st, s)
}

/* ────────────────────────────── header detection ────────────────────────────── */

const HEADER_WORDS = new Set(
  (
    'id ids review reviews reviewer rating ratings rate star stars score scores date dates time timestamp created updated submitted ' +
    'name names first last author user username customer email mail title titles headline subject product products item items sku ' +
    'model variant comment comments feedback text body content message description answer response responses notes note opinion ' +
    'testimonial verbatim pros cons likes dislikes recommend recommended verified helpful votes vote country region city state ' +
    'source channel platform order number no num url link status type category tag tags price qty quantity age gender language ' +
    'overall would column col field value values metric question'
  ).split(' '),
)

const QUESTION_OPENER =
  /^(?:tell us|please|describe|share|rate|what did you|what do you|what would you|what is the|what was the|how would you|how likely|how many|how satisfied|how did you|how do you|would you|did you|do you|which|any other|anything else|your (?:review|feedback|comments?|thoughts|experience)|in your own words|why did you)\b/i

function cellKind(value) {
  const v = String(value ?? '').trim()
  if (!v) return 'empty'
  if (/^[-+]?[$€£]?\s?\d[\d,.]*\s?%?$/.test(v)) return 'number'
  if (/^\d+(?:[.,]\d+)?\s*(?:\/|out of|of)\s*\d+$/i.test(v) || /^\d+(?:[.,]\d+)?\s*stars?$/i.test(v) || /^[★⭐☆]+$/.test(v)) return 'number'
  if (/^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}(?:[ T]\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?\s*(?:[ap]m|z|[+-]\d{2}:?\d{2})?)?$/i.test(v)) return 'date'
  if (/^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2},? \d{2,4}$/i.test(v) || /^\d{1,2} (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{2,4}$/i.test(v)) return 'date'
  if (/^(?:true|false|yes|no|y|n)$/i.test(v)) return 'flag'
  return v.split(/\s+/).length >= 4 ? 'text' : 'label'
}

function words(value) {
  return String(value ?? '').trim().split(/\s+/).filter(Boolean)
}

function looksLikeSentence(value) {
  const v = String(value ?? '').trim()
  return v.length > 60 && words(v).length >= 8
}

/**
 * Decide whether `candidate` is a header row by judging it against the rows below it, column by
 * column: a text label above numbers or dates is a header, a number above numbers is data, a known
 * header word is a header, a survey question is a header however long it is, and a first person
 * sentence above more sentences is data. Returns true for "this row is a header".
 */
export function isHeaderRow(candidate, below) {
  const sample = (below || []).slice(0, 60)
  const width = Math.max(candidate.length, ...sample.map((r) => r.length), 0)
  if (sample.length === 0) {
    // Nothing to compare with: a row of labels is a header, a row holding a review is not.
    return !candidate.some((cell) => looksLikeSentence(cell) && !QUESTION_OPENER.test(String(cell).trim()) && !/\?\s*$/.test(String(cell)))
  }
  let header = 0
  let data = 0
  for (let c = 0; c < width; c++) {
    const top = String(candidate[c] ?? '').trim()
    if (!top) continue
    const topKind = cellKind(top)
    const values = []
    for (const row of sample) {
      const v = String(row[c] ?? '').trim()
      if (v) values.push(v)
    }
    if (values.length === 0) {
      // A label above an empty column is still a label.
      if (topKind === 'label') header += 0.5
      continue
    }
    const kinds = { number: 0, date: 0, flag: 0, label: 0, text: 0 }
    let totalWords = 0
    for (const v of values) {
      kinds[cellKind(v)] += 1
      totalWords += words(v).length
    }
    const share = (k) => kinds[k] / values.length
    const typed = share('number') >= 0.7 ? 'number' : share('date') >= 0.7 ? 'date' : share('flag') >= 0.7 ? 'flag' : ''
    if (typed) {
      if (topKind === typed) data += 2
      else if (topKind === 'label' || topKind === 'text') header += 2
      continue
    }
    const tokens = top.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean)
    const avgWords = totalWords / values.length
    const topWords = words(top).length
    if (topKind === 'number' || topKind === 'date') {
      // A number or a date sitting above free text is not a label.
      data += 1
      continue
    }
    if (tokens.length > 0 && tokens.length <= 4 && tokens.every((t) => HEADER_WORDS.has(t) || /^\d+$/.test(t))) header += 2
    if (/[?:]\s*$/.test(top) || QUESTION_OPENER.test(top)) header += 1.5
    else if (looksLikeSentence(top) && /\b(?:i|i'm|i've|my|me|we|our)\b/i.test(top)) data += 1.5
    if (values.some((v) => v.toLowerCase() === top.toLowerCase())) data += 1.5
    if (avgWords >= 8 && topWords <= 3) header += 1
    else if (avgWords >= 8 && topWords >= avgWords * 0.5 && !/[?:]\s*$/.test(top) && !QUESTION_OPENER.test(top)) data += 0.5
  }
  if (header !== data) return header > data
  // No evidence either way: a short label with no sentence punctuation is a header.
  return !candidate.some((cell) => looksLikeSentence(cell) || (words(cell).length >= 4 && /[.!]\s*$/.test(String(cell).trim())))
}

function filledCount(row) {
  let n = 0
  for (const cell of row) if (String(cell ?? '').trim() !== '') n += 1
  return n
}

/**
 * Report exports often put a title, a date line or a note above the real table. Those rows fill one
 * cell while the table below fills several. Returns how many leading rows to set aside.
 */
export function countTitleRows(rows) {
  if (rows.length < 3) return 0
  const counts = rows.slice(0, 40).map(filledCount)
  const sorted = counts.slice().sort((a, b) => a - b)
  const typical = sorted[Math.floor(sorted.length / 2)]
  if (typical < 2) return 0
  let k = 0
  while (k < Math.min(rows.length - 2, 12) && counts[k] <= Math.max(1, Math.floor(typical / 3))) k += 1
  // Everything left must still hold a table.
  return rows.length - k >= 1 ? k : 0
}

/**
 * Turn raw rows into { headers, rows } with every row padded to the same width.
 * Title rows above the table are set aside, the header row is found by comparing it with the rows
 * under it, and blank or duplicate header names are repaired so each column has a unique label.
 */
export function rowsToTable(rawRows) {
  const all = (rawRows || []).filter((r) => Array.isArray(r) && r.some((c) => String(c ?? '').trim() !== '')).map((r) => r.map((c) => String(c ?? '')))
  if (all.length === 0) return { headers: [], rows: [], hadHeader: false, titleRows: [] }

  const skipped = countTitleRows(all)
  const titleRows = all.slice(0, skipped).map((r) => r.filter((c) => c.trim() !== '').join(' ').replace(/\s+/g, ' ').trim())
  const rows = all.slice(skipped)
  const width = rows.reduce((max, r) => Math.max(max, r.length), 0)
  const first = rows[0]
  const hadHeader = isHeaderRow(first, rows.slice(1))
  const headerSource = hadHeader ? first : []
  const seen = new Map()
  const headers = []
  for (let i = 0; i < width; i++) {
    let name = String(headerSource[i] ?? '').replace(/\s+/g, ' ').trim()
    if (!name) name = `Column ${i + 1}`
    const count = (seen.get(name.toLowerCase()) || 0) + 1
    seen.set(name.toLowerCase(), count)
    headers.push(count > 1 ? `${name} (${count})` : name)
  }
  const body = (hadHeader ? rows.slice(1) : rows).map((r) => {
    const out = new Array(width)
    for (let i = 0; i < width; i++) out[i] = String(r[i] ?? '')
    return out
  })
  return { headers, rows: body, hadHeader, titleRows }
}

export function parseCsvTable(text, options) {
  const { rows, delimiter, unterminatedQuotes } = parseCsv(text, options)
  return { ...rowsToTable(rows), delimiter, unterminatedQuotes }
}

const FORMULA_TRIGGER = /^[=+\-@]/

/**
 * Escape one cell. Strings that a spreadsheet would run as a formula (first visible character is
 * = + - or @) get a single quote in front so they open as plain text.
 */
export function escapeCsvCell(value, { delimiter = ',', guardFormulas = true } = {}) {
  if (value === null || value === undefined) return ''
  let s
  if (typeof value === 'number') {
    s = Number.isFinite(value) ? String(value) : ''
  } else if (typeof value === 'boolean') {
    s = value ? 'yes' : 'no'
  } else {
    s = String(value)
    if (guardFormulas && (FORMULA_TRIGGER.test(s.trimStart()) || /^[\t\r]/.test(s))) s = `'${s}`
  }
  const needsQuotes = s.includes('"') || s.includes(delimiter) || /[\n\r]/.test(s) || /^\s|\s$/.test(s)
  return needsQuotes ? `"${s.replace(/"/g, '""')}"` : s
}

/** Serialize rows (arrays of cells) to CSV text. */
export function toCsv(rows, { delimiter = ',', newline = '\r\n', guardFormulas = true } = {}) {
  return rows.map((row) => row.map((cell) => escapeCsvCell(cell, { delimiter, guardFormulas })).join(delimiter)).join(newline)
}
