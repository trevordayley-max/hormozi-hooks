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
  // The text of each sampled record, for a closer look when the first ones carry no delimiter.
  const records = []
  let recordStart = 0

  const endLine = (end) => {
    if (lineHasContent) {
      current.forEach((n, i) => counts[i].push(n))
      records.push(s.slice(recordStart, end))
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
      const end = i
      if (ch === '\r' && s[i + 1] === '\n') i += 1
      endLine(end)
      recordStart = i + 1
    } else {
      if (!inQuotes) {
        const idx = CANDIDATE_DELIMITERS.indexOf(ch)
        if (idx !== -1) current[idx] += 1
      }
      if (ch !== ' ') lineHasContent = true
    }
  }
  if (lines < sampleLines) endLine(s.length)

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
  // The exception is a report export: a title line or two, then a real table.
  if (bestIndex !== -1 && counts[bestIndex].length > 1 && counts[bestIndex][0] === 0 && !tableUnderTitleLines(records, counts[bestIndex], best)) return ''
  return best
}

/** Split one record on a delimiter, leaving quoted cells whole. Only used on the first few records. */
function splitRecord(record, delim) {
  const cells = []
  let cell = ''
  let inQuotes = false
  for (let i = 0; i < record.length; i++) {
    const ch = record[i]
    if (ch === '"') inQuotes = !inQuotes
    else if (ch === delim && !inQuotes) {
      cells.push(cell.trim())
      cell = ''
    } else cell += ch
  }
  cells.push(cell.trim())
  return cells
}

/**
 * True when the records that carry no delimiter are title lines sitting above a table: every record
 * from the first delimited one on has the same number of cells, and the table shows it is one (a
 * header row of known column names, or a column of numbers or dates).
 */
function tableUnderTitleLines(records, perLine, delim) {
  const start = perLine.findIndex((n) => n > 0)
  if (start < 1 || start > MAX_TITLE_ROWS) return false
  const table = perLine.slice(start)
  if (table.length < 3 || table.some((n) => n !== perLine[start])) return false
  const rows = records.slice(start).map((r) => splitRecord(r, delim))
  if (strongHeaderRow(rows[0])) return true
  for (let c = 0; c < rows[0].length; c++) {
    let typed = 0
    for (const row of rows.slice(1)) {
      const kind = cellKind(row[c])
      if (kind === 'number' || kind === 'date') typed += 1
    }
    if (typed >= (rows.length - 1) * 0.7) return true
  }
  return false
}

/**
 * A quoted cell that has swallowed this many line breaks is looked at: when the lines inside it read
 * like rows of the table, the quote was never closed. A long pasted review is left alone.
 */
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
    quoteCheckedTo: 0,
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

/**
 * Do the lines a quoted cell has swallowed look like rows of the table? A row has as many delimiters
 * as the rows above it and, when the first column holds numbers or dates, starts with one. Prose
 * does not. With one column, or nothing above to compare with, there is no telling, and the answer
 * is yes so that one typo cannot swallow the file.
 */
function swallowedRows(st, s, upTo) {
  const from = st.quoteCheckedTo
  st.quoteCheckedTo = upTo
  const sample = st.rows.slice(0, 200)
  if (sample.length === 0 || !st.delim) return true
  const widths = new Map()
  for (const row of sample) widths.set(row.length, (widths.get(row.length) || 0) + 1)
  let width = 0
  let seen = 0
  for (const [w, n] of widths) if (n > seen || (n === seen && w > width)) [width, seen] = [w, n]
  if (width < 2) return true
  const firstKinds = { number: 0, date: 0 }
  for (const row of sample.slice(1)) {
    const kind = cellKind(row[0])
    if (kind in firstKinds) firstKinds[kind] += 1
  }
  const body = Math.max(1, sample.length - 1)
  const firstKind = sample.length > 1 && firstKinds.number / body >= 0.8 ? 'number' : sample.length > 1 && firstKinds.date / body >= 0.8 ? 'date' : ''
  const lines = s.slice(from, upTo).split(/\r\n|\n|\r/).slice(1).filter((line) => line.trim() !== '')
  if (lines.length === 0) return false
  let rowLike = 0
  for (const line of lines) {
    let delims = 0
    for (let k = 0; k < line.length; k++) if (line[k] === st.delim) delims += 1
    if (delims < width - 1) continue
    if (firstKind && cellKind(line.slice(0, line.indexOf(st.delim))) !== firstKind) continue
    rowLike += 1
  }
  return rowLike >= lines.length / 2
}

/** Go back to the start of the current record and read it again with the open quote ending at the line end. */
function recoverOpenQuote(st) {
  if (!st.closeAtLineEnd.has(st.quoteOpenAt)) st.unterminatedQuotes += 1
  st.closeAtLineEnd.add(st.quoteOpenAt)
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
        if (st.quoteLineBreaks % MAX_QUOTED_LINE_BREAKS === 0 && swallowedRows(st, s, i)) {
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
      st.quoteCheckedTo = i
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
    // Already told to end at its line end, and its line is the last one: the file ends here.
    if (st.closeAtLineEnd.has(st.quoteOpenAt)) {
      st.inQuotes = false
      break
    }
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

// How a form or a survey words the box the customer types into. Any length, with or without a question mark.
const QUESTION_OPENER =
  /^(?:tell us|please|describe|share|rate|what did you|what do you|what would you|what is the|what was the|how would you|how likely|how many|how satisfied|how did you|how do you|how has|how have|how does|how was|how is|would you|did you|do you|have you|are you|were you|is there|which|any other|anything else|anything you|your (?:honest |overall |own )?(?:review|feedback|comments?|thoughts|experience|opinion|story|answer)|in your own words|why did you|why do you|we would love|we'd love|we’d love|we would like|we'd like|we’d like|we want to|let us know|help us|leave (?:a|your)|write (?:a|your)|add (?:a|your)|enter (?:a|your)|type (?:a|your))\b/i

// The brand speaking to the customer, and the customer speaking for themselves.
const SECOND_PERSON = /\b(?:you|your|yours)\b/i
const FIRST_PERSON_SINGULAR = /\b(?:i|i'm|i’m|i've|i’ve|i'd|i’d|my|me|mine|myself)\b/i
const FIRST_PERSON_PLURAL = /\b(?:we|we're|we’re|we've|we’ve|our|ours)\b/i
const ENDS_SENTENCE = /[.!…]["'”’)\]]*\s*$/
const ENDS_ANY_STOP = /[.!?…]["'”’)\]]*\s*$/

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

function headerTokens(value) {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean)
}

/** Made only of words that name columns ("Order", "Star rating", "Review text"). */
function isKnownHeaderLabel(value) {
  const tokens = headerTokens(value)
  return tokens.length > 0 && tokens.length <= 4 && tokens.every((t) => HEADER_WORDS.has(t) || /^\d+$/.test(t))
}

/** A row where every filled cell is a known column name: a header whatever sits around it. */
function strongHeaderRow(row) {
  const filled = (row || []).filter((cell) => String(cell ?? '').trim() !== '')
  return filled.length >= 2 && filled.every(isKnownHeaderLabel)
}

/**
 * Weigh `candidate` as a header row against the rows below it, column by column: a text label above
 * numbers or dates is a header, a number above numbers is data, a known header word is a header, a
 * prompt is a header however long it is (a question, a line that speaks to "you", a line with no
 * full stop above sentences that have one), and a customer speaking for themselves is data.
 * Returns the two weights, so a caller can tell a clear call from a close one.
 */
export function judgeHeaderRow(candidate, below) {
  const sample = (below || []).slice(0, 60)
  const width = Math.max(candidate.length, ...sample.map((r) => r.length), 0)
  if (sample.length === 0) {
    // Nothing to compare with: a row of labels is a header, a row holding a review is not.
    const isHeader = !candidate.some((cell) => looksLikeSentence(cell) && !QUESTION_OPENER.test(String(cell).trim()) && !/\?\s*$/.test(String(cell)))
    return { isHeader, header: isHeader ? 1 : 0, data: isHeader ? 0 : 1 }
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
    let stopped = 0
    for (const v of values) {
      kinds[cellKind(v)] += 1
      totalWords += words(v).length
      if (ENDS_ANY_STOP.test(v)) stopped += 1
    }
    const share = (k) => kinds[k] / values.length
    const typed = share('number') >= 0.7 ? 'number' : share('date') >= 0.7 ? 'date' : share('flag') >= 0.7 ? 'flag' : ''
    if (typed) {
      if (topKind === typed) data += 2
      // "Stars" above a column of numbers settles it more firmly than any sentence beside it can undo.
      else if (topKind === 'label' || topKind === 'text') header += isKnownHeaderLabel(top) ? 3 : 2
      continue
    }
    const avgWords = totalWords / values.length
    const topWords = words(top).length
    if (topKind === 'number' || topKind === 'date') {
      // A number or a date sitting above free text is not a label.
      data += 1
      continue
    }
    if (isKnownHeaderLabel(top)) header += 2

    const own = FIRST_PERSON_SINGULAR.test(top)
    const toCustomer = SECOND_PERSON.test(top)
    const asksQuestion = /\?\s*$/.test(top)
    // A prompt: a known opener, a trailing colon, or a question that is not the customer's own.
    const prompt = QUESTION_OPENER.test(top) || /:\s*$/.test(top) || (asksQuestion && (toCustomer || !own))
    if (prompt) header += 1.5
    else if (asksQuestion && own) data += 1.5
    else if (looksLikeSentence(top) && (own || (FIRST_PERSON_PLURAL.test(top) && !toCustomer))) data += 1.5
    // "Your feedback on the kit after your first wedding": the brand speaking, not a customer.
    if (toCustomer && !own && topWords >= 3) header += 1.5

    // Reviews end in a full stop. Column titles do not.
    if (topWords >= 2 && ENDS_SENTENCE.test(top)) data += 1.5
    else if (topWords >= 4 && !ENDS_ANY_STOP.test(top) && values.length >= 2 && stopped / values.length >= 0.6) header += 1.5

    if (values.some((v) => v.toLowerCase() === top.toLowerCase())) data += 1.5
    if (avgWords >= 8 && topWords <= 3) header += 1
    else if (avgWords >= 8 && topWords >= avgWords * 0.5 && !prompt) data += 0.5
  }
  if (header !== data) return { isHeader: header > data, header, data }
  // No evidence either way: a short label with no sentence punctuation is a header.
  const isHeader = !candidate.some((cell) => looksLikeSentence(cell) || (words(cell).length >= 4 && /[.!]\s*$/.test(String(cell).trim())))
  return { isHeader, header, data }
}

/** True when `candidate` reads as a header row above `below`. See judgeHeaderRow for the rules. */
export function isHeaderRow(candidate, below) {
  return judgeHeaderRow(candidate, below).isHeader
}

function filledCount(row) {
  let n = 0
  for (const cell of row) if (String(cell ?? '').trim() !== '') n += 1
  return n
}

/** Most leading rows that can be set aside as titles above a table. */
const MAX_TITLE_ROWS = 12

/**
 * Report exports often put a title, a date line or a note above the real table. Returns how many
 * leading rows to set aside. Two signs, either is enough:
 * 1. A row of known column names further down, with only thinner rows above it.
 * 2. Leading rows that fill far fewer cells than the table does and carry no review: a row that is
 *    thin only because its other cells are blank, with a sentence in the text column, is data.
 */
export function countTitleRows(rows) {
  if (rows.length < 3) return 0
  const head = rows.slice(0, 40)
  const counts = head.map(filledCount)
  const sorted = counts.slice().sort((a, b) => a - b)
  const typical = sorted[Math.floor(sorted.length / 2)]
  if (typical < 2) return 0
  const limit = Math.min(rows.length - 2, MAX_TITLE_ROWS)

  for (let h = 1; h <= limit; h++) {
    if (counts[h] < 2 || !strongHeaderRow(rows[h])) continue
    if (counts.slice(0, h).every((n) => n < counts[h])) return h
    break
  }

  // Which columns hold free text in the body of the table.
  const width = head.reduce((max, r) => Math.max(max, r.length), 0)
  const textColumn = []
  for (let c = 0; c < width; c++) {
    let filled = 0
    let total = 0
    for (let r = 0; r < head.length; r++) {
      if (counts[r] < typical) continue
      const v = String(head[r][c] ?? '').trim()
      if (!v) continue
      filled += 1
      total += words(v).length
    }
    textColumn.push(filled > 0 && total / filled >= 6)
  }
  const carriesReview = (row) => row.some((cell, c) => textColumn[c] && words(cell).length >= 6)
  let k = 0
  while (k < limit && counts[k] <= Math.max(1, Math.floor(typical / 2)) && counts[k] < typical && !carriesReview(rows[k])) k += 1
  // Everything left must still hold a table.
  return rows.length - k >= 1 ? k : 0
}

/**
 * Turn raw rows into { headers, rows } with every row padded to the same width.
 * Title rows above the table are set aside, the header row is found by comparing it with the rows
 * under it, and blank or duplicate header names are repaired so each column has a unique label.
 * `headerDoubt` is set when the call on the first row was close: 'header' when it was taken as
 * column names but could be a review, 'data' when it was taken as a review but could be a title.
 */
export function rowsToTable(rawRows) {
  const all = (rawRows || []).filter((r) => Array.isArray(r) && r.some((c) => String(c ?? '').trim() !== '')).map((r) => r.map((c) => String(c ?? '')))
  if (all.length === 0) return { headers: [], rows: [], hadHeader: false, titleRows: [], headerDoubt: '' }

  const skipped = countTitleRows(all)
  const titleRows = all.slice(0, skipped).map((r) => r.filter((c) => c.trim() !== '').join(' ').replace(/\s+/g, ' ').trim())
  const rows = all.slice(skipped)
  const width = rows.reduce((max, r) => Math.max(max, r.length), 0)
  const first = rows[0]
  const verdict = judgeHeaderRow(first, rows.slice(1))
  const hadHeader = verdict.isHeader
  const wordy = first.some((cell) => words(cell).length >= 2)
  let headerDoubt = ''
  if (rows.length > 1 && wordy && Math.abs(verdict.header - verdict.data) < 2) headerDoubt = hadHeader ? 'header' : 'data'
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
  return { headers, rows: body, hadHeader, titleRows, headerDoubt }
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
