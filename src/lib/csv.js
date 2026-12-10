// A small CSV reader and writer. No dependencies, runs under Node and the browser.
//
// Reader: BOM, quoted fields with embedded delimiters, quotes and newlines, CRLF / LF / CR line
// endings, comma / semicolon / tab / pipe delimiters (auto detected), blank rows, ragged rows.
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

/**
 * Parse CSV text into an array of rows (arrays of strings).
 * Rows where every cell is blank are dropped. Returns the delimiter that was used.
 */
export function parseCsv(text, { delimiter } = {}) {
  const s = stripBom(text)
  const delim = delimiter ?? detectDelimiter(s)
  const rows = []
  let row = []
  let field = ''
  let inQuotes = false
  let fieldWasQuoted = false
  let afterClosingQuote = false

  const pushField = () => {
    row.push(fieldWasQuoted ? field : field.trim())
    field = ''
    fieldWasQuoted = false
    afterClosingQuote = false
  }
  const pushRow = () => {
    pushField()
    if (row.some((cell) => cell.trim() !== '')) rows.push(row)
    row = []
  }

  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (inQuotes) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          field += '"'
          i += 1
        } else {
          inQuotes = false
          afterClosingQuote = true
        }
      } else {
        field += ch
      }
      continue
    }
    if (ch === '"' && !afterClosingQuote && field.trim() === '') {
      // Opening quote at the start of a field (leading spaces are ignored).
      inQuotes = true
      fieldWasQuoted = true
      field = ''
    } else if (ch === delim) {
      pushField()
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i += 1
      pushRow()
    } else if (afterClosingQuote && (ch === ' ' || ch === '\t')) {
      // Ignore padding between a closing quote and the next delimiter.
    } else {
      // Includes stray quotes in the middle of an unquoted field: keep them as typed.
      field += ch
    }
  }
  // Last record when the file does not end with a newline.
  if (field !== '' || row.length > 0 || fieldWasQuoted) pushRow()

  return { rows, delimiter: delim }
}

function looksLikeDataRow(row) {
  // A header is a short label. A cell that reads like a sentence means the file has no header row.
  return row.some((cell) => cell.length > 60 && cell.trim().split(/\s+/).length >= 8)
}

/**
 * Turn raw rows into { headers, rows } with every row padded to the same width.
 * Blank and duplicate header names are repaired so each column has a unique label.
 */
export function rowsToTable(rawRows) {
  const rows = (rawRows || []).filter((r) => Array.isArray(r) && r.some((c) => String(c ?? '').trim() !== ''))
  if (rows.length === 0) return { headers: [], rows: [], hadHeader: false }

  const width = rows.reduce((max, r) => Math.max(max, r.length), 0)
  const first = rows[0].map((c) => String(c ?? ''))
  const hadHeader = !looksLikeDataRow(first)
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
  return { headers, rows: body, hadHeader }
}

export function parseCsvTable(text, options) {
  const { rows, delimiter } = parseCsv(text, options)
  return { ...rowsToTable(rows), delimiter }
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
