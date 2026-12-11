// Turn an uploaded file (CSV, TSV or XLSX) into a table of strings, with readable errors for
// everything else. No DOM access here: the caller passes the file name and its bytes.

import { parseCsv, parseCsvAsync, rowsToTable } from './csv.js'
import { readXlsxSheets, looksLikeXlsx } from './xlsx.js'
import { detectColumns } from './reviews.js'

export const MAX_FILE_BYTES = 25 * 1024 * 1024
export const TOO_LARGE_MESSAGE = 'This file is larger than 25 MB. Export a smaller date range and try again.'

const NOT_A_SPREADSHEET = 'It does not look like a CSV or XLSX file. Upload a spreadsheet export of your reviews.'

export class IngestError extends Error {
  constructor(message) {
    super(message)
    this.name = 'IngestError'
  }
}

function extension(name) {
  const match = /\.([a-z0-9]+)$/i.exec(String(name || ''))
  return match ? match[1].toLowerCase() : ''
}

function startsWith(bytes, signature, offset = 0) {
  if (bytes.length < offset + signature.length) return false
  for (let i = 0; i < signature.length; i++) if (bytes[offset + i] !== signature[i]) return false
  return true
}

const ascii = (s) => Array.from(s, (c) => c.charCodeAt(0))

/** File types recognised by their first bytes, whatever the file is called. */
const SIGNATURES = [
  { what: 'a PNG image', bytes: [0x89, 0x50, 0x4e, 0x47] },
  { what: 'a JPEG image', bytes: [0xff, 0xd8, 0xff] },
  { what: 'a GIF image', bytes: ascii('GIF8') },
  { what: 'a PDF', bytes: ascii('%PDF') },
  { what: 'a web font', bytes: ascii('wOFF') },
  { what: 'a web font', bytes: ascii('wOF2') },
  { what: 'a font file', bytes: ascii('OTTO') },
  { what: 'a font file', bytes: [0x00, 0x01, 0x00, 0x00, 0x00] },
  { what: 'a video or audio file', bytes: ascii('ftyp'), offset: 4 },
  { what: 'a video or audio file', bytes: [0x1a, 0x45, 0xdf, 0xa3] },
  { what: 'an audio file', bytes: ascii('ID3') },
  { what: 'an audio file', bytes: ascii('OggS') },
  { what: 'an audio file', bytes: ascii('fLaC') },
  { what: 'a media file', bytes: ascii('RIFF') },
  { what: 'an image', bytes: ascii('II*\u0000') },
  { what: 'an image', bytes: ascii('MM\u0000*') },
  { what: 'a Photoshop file', bytes: ascii('8BPS') },
  { what: 'a compressed archive', bytes: [0x1f, 0x8b] },
  { what: 'a compressed archive', bytes: ascii('7z¼¯') },
  { what: 'a compressed archive', bytes: ascii('Rar!') },
  { what: 'a compressed archive', bytes: ascii('BZh') },
  { what: 'a database file', bytes: ascii('SQLite format 3') },
  { what: 'a program file', bytes: [0x7f, 0x45, 0x4c, 0x46] },
]

/** Bytes that plain text never holds: NUL and the other control codes, leaving out tab, line feed, form feed and carriage return. */
function hasControlBytes(bytes, limit = 4096) {
  const end = Math.min(bytes.length, limit)
  for (let i = 0; i < end; i++) {
    const b = bytes[i]
    if (b < 0x09 || b === 0x0b || (b > 0x0d && b < 0x20) || b === 0x7f) return true
  }
  return false
}

/**
 * Name the kind of binary file these bytes are, or '' when no known signature matches.
 * A signature made of plain letters ("ID3", "OTTO", "GIF8", "RIFF") is also how an ordinary cell can
 * start, so it only counts when the bytes after it are not text. A real font, sound or image file
 * has control bytes within its first few hundred bytes. A PDF can be all text, so it is also known
 * by the object markers every PDF carries.
 */
export function sniffBinary(bytes) {
  for (const sig of SIGNATURES) {
    if (!startsWith(bytes, sig.bytes, sig.offset || 0)) continue
    const lettersOnly = sig.bytes.every((b) => b >= 0x20 && b < 0x7f)
    if (!lettersOnly || hasControlBytes(bytes)) return sig.what
    if (sig.what === 'a PDF' && (hasBytes(bytes, 'endobj', 2_000_000) || hasBytes(bytes, '%%EOF', 2_000_000))) return sig.what
  }
  return ''
}

function hasBytes(bytes, text, limit = bytes.length) {
  const needle = ascii(text)
  const end = Math.min(bytes.length, limit) - needle.length
  outer: for (let i = 0; i <= end; i++) {
    for (let j = 0; j < needle.length; j++) if (bytes[i + j] !== needle[j]) continue outer
    return true
  }
  return false
}

/** UTF-16 with no byte order mark: plain text shows up as a zero in every second byte. */
function guessUtf16(bytes) {
  const n = Math.min(bytes.length - (bytes.length % 2), 4000)
  if (n < 8) return ''
  let evenZeros = 0
  let oddZeros = 0
  for (let i = 0; i < n; i += 2) {
    if (bytes[i] === 0) evenZeros += 1
    if (bytes[i + 1] === 0) oddZeros += 1
  }
  const pairs = n / 2
  if (oddZeros / pairs > 0.6 && evenZeros / pairs < 0.05) return 'utf-16le'
  if (evenZeros / pairs > 0.6 && oddZeros / pairs < 0.05) return 'utf-16be'
  return ''
}

const ENCODING_LABELS = { 'utf-8': 'UTF-8', 'utf-16le': 'UTF-16 (little endian)', 'utf-16be': 'UTF-16 (big endian)', 'windows-1252': 'Windows 1252', macintosh: 'Mac Roman' }

function decodeWith(encoding, bytes, fatal = false) {
  return new TextDecoder(encoding, { fatal }).decode(bytes)
}

function decodeWindows1252(bytes) {
  try {
    return decodeWith('windows-1252', bytes)
  } catch {
    // Runtimes without the legacy table: Latin 1 covers every letter that matters here.
    let text = ''
    for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
    return text
  }
}

// Mac Roman, bytes 0x80 to 0xFF. Kept here so the result does not depend on the runtime's tables.
const MAC_ROMAN_HIGH = 'ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»… ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ'

function decodeMacRoman(bytes) {
  let text = ''
  for (let i = 0; i < bytes.length; i += 8192) {
    const chunk = bytes.subarray(i, i + 8192)
    const codes = new Array(chunk.length)
    for (let k = 0; k < chunk.length; k++) codes[k] = chunk[k] < 0x80 ? chunk[k] : MAC_ROMAN_HIGH.charCodeAt(chunk[k] - 0x80)
    text += String.fromCharCode(...codes)
  }
  return text
}

// What review text really holds beyond plain ASCII: curly quotes, dashes, a few symbols and the
// accented letters of western European languages.
const TYPOGRAPHIC = new Set('\u2018\u2019\u201C\u201D\u2013\u2014\u2026\u2022\u2122\u00AE\u00A9\u00B0\u20AC\u00A3\u00AB\u00BB\u00A1\u00BF\u00BD\u00D7')
const COMMON_LOWER = new Set('\u00E0\u00E1\u00E2\u00E4\u00E3\u00E5\u00E7\u00E8\u00E9\u00EA\u00EB\u00EC\u00ED\u00EE\u00EF\u00F1\u00F2\u00F3\u00F4\u00F6\u00F5\u00F9\u00FA\u00FB\u00FC\u0153\u00E6\u00F8\u00DF')
const COMMON_UPPER = new Set('\u00C0\u00C1\u00C2\u00C4\u00C3\u00C5\u00C7\u00C8\u00C9\u00CA\u00CB\u00CC\u00CD\u00CE\u00CF\u00D1\u00D2\u00D3\u00D4\u00D6\u00D5\u00D9\u00DA\u00DB\u00DC\u0152\u00C6\u00D8\u00D0\u0160\u017D\u0178')
const isLower = (ch) => ch !== undefined && ch.toLowerCase() === ch && ch.toUpperCase() !== ch
const isLetter = (ch) => ch !== undefined && ch.toLowerCase() !== ch.toUpperCase()

/**
 * How much a decoded text reads like real writing, judged on its non ASCII characters only. Curly
 * quotes and dashes where punctuation goes and accented letters inside words add to the score. A
 * capital accented letter after a small one ("donÕt", "cafŽ"), a stray symbol or a control code
 * takes away. `odd` counts the characters that took away.
 */
function plausibility(text) {
  let score = 0
  let odd = 0
  let high = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code < 0x80) continue
    high += 1
    const ch = text[i]
    const prev = text[i - 1]
    const next = text[i + 1]
    let points
    if (code === 0xa0) points = 0
    else if (TYPOGRAPHIC.has(ch)) {
      // A dash or a double quote wedged between two small letters ("Se–ora") is no punctuation.
      const wedged = isLower(prev) && isLower(next) && ch !== '\u2019' && ch !== '\u2018'
      points = wedged ? 0 : 2
    } else if (COMMON_LOWER.has(ch)) points = isLetter(prev) || isLetter(next) ? 1 : -1
    else if (COMMON_UPPER.has(ch)) points = isLower(prev) ? -3 : isLetter(next) ? 0 : -1
    else points = code < 0xa0 ? -4 : -2
    if (points < 0) odd += 1
    score += points
  }
  return { score, odd, high }
}

/**
 * Decode text bytes. Order: byte order marks; UTF-16 without a mark when the zero byte pattern makes
 * it plain; strict UTF-8; UTF-8 with a few bad bytes (those become U+FFFD and the rest of the file
 * keeps its letters); then the two old single byte encodings a spreadsheet export can be in, Windows
 * 1252 and Mac Roman, whichever reads more like real text.
 * `assumed` is true when the encoding was a guess the user should know about. `certain` is false
 * when the guess could be wrong: the caller must then keep every sentence that holds a non ASCII
 * character out of quotation marks.
 */
export function decodeBytes(bytes) {
  const done = (encoding, text, assumed, certain = true) => ({ text, encoding, label: ENCODING_LABELS[encoding], assumed, certain, replacements: (text.match(/\uFFFD/g) || []).length })
  if (startsWith(bytes, [0xef, 0xbb, 0xbf])) return done('utf-8', decodeWith('utf-8', bytes), false)
  if (startsWith(bytes, [0xff, 0xfe])) return done('utf-16le', decodeWith('utf-16le', bytes), false)
  if (startsWith(bytes, [0xfe, 0xff])) return done('utf-16be', decodeWith('utf-16be', bytes), false)
  const wide = guessUtf16(bytes)
  if (wide) return done(wide, decodeWith(wide, bytes), true)
  try {
    return done('utf-8', decodeWith('utf-8', bytes, true), false)
  } catch {
    // Not valid UTF-8.
  }

  // Judge on a stretch of the file that starts just before its first non ASCII byte, so a large
  // file costs no more than a small one.
  let first = 0
  while (first < bytes.length && bytes[first] < 0x80) first += 1
  const from = Math.max(0, first - 1000)
  const sample = bytes.length - from > 400_000 ? bytes.subarray(from, from + 400_000) : bytes.subarray(from)

  // Mostly UTF-8 with a damaged byte here and there? Count what decodes against what does not.
  const loose = decodeWith('utf-8', sample)
  let valid = 0
  let broken = 0
  for (let i = 0; i < loose.length; i++) {
    const code = loose.charCodeAt(i)
    if (code === 0xfffd) broken += 1
    else if (code >= 0x80 && !(code >= 0xdc00 && code <= 0xdfff)) valid += 1
  }
  if (valid >= 2 && valid >= broken * 2) return done('utf-8', decodeWith('utf-8', bytes), false)

  const asWindows = plausibility(decodeWindows1252(sample))
  const asMac = plausibility(decodeMacRoman(sample))
  const macWins = asMac.score > asWindows.score
  const best = macWins ? asMac : asWindows
  const other = macWins ? asWindows : asMac
  // A clear call: nothing odd in the winner, and the other reading is plainly worse.
  let certain = best.odd === 0 && best.score - other.score >= Math.max(2, best.high * 0.25)
  // A few valid UTF-8 sequences among the bad ones: it may be UTF-8 after all.
  if (valid > 0) certain = false
  return done(macWins ? 'macintosh' : 'windows-1252', macWins ? decodeMacRoman(bytes) : decodeWindows1252(bytes), true, certain)
}

/** Share of characters that never appear in a text export: control codes and undecodable bytes. */
function junkShare(text) {
  const sample = text.length > 20000 ? text.slice(0, 20000) : text
  if (!sample) return 0
  let junk = 0
  for (let i = 0; i < sample.length; i++) {
    const code = sample.charCodeAt(i)
    if (code === 0xfffd || (code < 32 && code !== 9 && code !== 10 && code !== 13) || (code >= 127 && code <= 159)) junk += 1
  }
  return junk / sample.length
}

function looksLikeJson(text) {
  const t = text.trim()
  if (!t || !/^[[{]/.test(t) || !/[\]}]$/.test(t)) return false
  if (t.length > 2_000_000) return /^[[{]\s*["[{]/.test(t)
  try {
    JSON.parse(t)
    return true
  } catch {
    // Not one JSON document. One JSON object per line is still JSON.
  }
  const lines = t.split(/\r?\n/).filter((line) => line.trim() !== '').slice(0, 5)
  if (lines.length < 2) return false
  return lines.every((line) => {
    const l = line.trim()
    if (!/^\{.*\}$/.test(l)) return false
    try {
      JSON.parse(l)
      return true
    } catch {
      return false
    }
  })
}

/** Name the kind of markup document this text is (a web page, an SVG image, XML), or '' for anything else. */
function sniffMarkup(text) {
  const t = text.trim()
  if (!t.startsWith('<')) return ''
  const head = t.slice(0, 2000).toLowerCase()
  const declared = /^<\?xml\b|^<!doctype\b/.test(head)
  const root = /^<([a-z][\w:-]*)[\s>]/.exec(head)
  // A cell can start with a tag. A document starts with one and ends by closing it.
  const closesRoot = root && t.slice(-200).toLowerCase().trimEnd().endsWith(`</${root[1]}>`)
  if (!declared && !closesRoot) return ''
  if (/<svg[\s>]/.test(head)) return 'an SVG image'
  if (/^<!doctype html|<html[\s>]/.test(head)) return 'a web page'
  return 'an XML file'
}

/** Notes kept as Markdown: a heading line, or most lines opening with a list or heading mark. */
function looksLikeMarkdown(text) {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '').slice(0, 40)
  if (lines.length === 0) return false
  const marked = lines.filter((line) => /^\s*(?:#{1,6}\s|[-*+]\s|>\s|\d+[.)]\s|```)/.test(line)).length
  return /^#{1,6}\s/.test(lines[0]) || (lines.length >= 3 && marked / lines.length >= 0.6)
}

const headerKey = (headers) => headers.map((h) => h.toLowerCase().replace(/\s+/g, ' ').trim()).slice().sort().join('\u0001')

/** Reorder a sheet's rows so its columns line up with the main sheet's headers. */
function alignRows(table, headers) {
  const position = new Map(table.headers.map((h, i) => [h.toLowerCase().replace(/\s+/g, ' ').trim(), i]))
  const order = headers.map((h) => position.get(h.toLowerCase().replace(/\s+/g, ' ').trim()))
  return table.rows.map((row) => order.map((i) => (i === undefined ? '' : row[i])))
}

async function tableFromWorkbook(data, { xlsxReader }) {
  let sheets
  try {
    sheets = await readXlsxSheets(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), { reader: xlsxReader })
  } catch (error) {
    // A zip that carries no workbook part is some other archive or office document.
    if (!xlsxReader && !hasBytes(data, 'xl/', 1_000_000) && !hasBytes(data, 'workbook')) {
      throw new IngestError('This is a zip archive or another kind of document, not an Excel workbook. Upload a CSV or XLSX export of your reviews.')
    }
    throw new IngestError(error.message)
  }
  const all = sheets.map((sheet, index) => ({ name: sheet.name || `Sheet ${index + 1}`, table: rowsToTable(sheet.rows) }))
  const filled = all.filter((t) => t.table.rows.length > 0)
  if (filled.length === 0) throw new IngestError('This workbook has no rows of data.')

  // Score every sheet by how much its best column looks like review text.
  let chosen = null
  let bestScore = -Infinity
  for (const candidate of filled) {
    const detected = detectColumns(candidate.table.headers, candidate.table.rows)
    candidate.hasReviews = detected.text >= 0
    if (!candidate.hasReviews) continue
    const score = detected.columns[detected.text].textScore + Math.min(candidate.table.rows.length, 50) / 50
    if (score > bestScore) {
      bestScore = score
      chosen = candidate
    }
  }
  if (!chosen) chosen = filled[0]

  // Other sheets with the same columns (a sheet per year, per product, per source) are read too.
  const used = [chosen]
  const skipped = []
  const key = headerKey(chosen.table.headers)
  for (const sheet of all) {
    if (sheet === chosen) continue
    if (sheet.table.rows.length === 0) skipped.push({ name: sheet.name, reason: 'empty' })
    else if (!sheet.hasReviews) skipped.push({ name: sheet.name, reason: 'no review text' })
    else if (chosen.table.hadHeader && sheet.table.hadHeader && headerKey(sheet.table.headers) === key) used.push(sheet)
    else skipped.push({ name: sheet.name, reason: 'different columns' })
  }
  used.sort((a, b) => all.indexOf(a) - all.indexOf(b))
  const rows = []
  for (const sheet of used) for (const row of sheet === chosen ? sheet.table.rows : alignRows(sheet.table, chosen.table.headers)) rows.push(row)

  return {
    ...chosen.table,
    rows,
    titleRows: used.flatMap((s) => s.table.titleRows || []),
    kind: 'xlsx',
    sheet: used.map((s) => s.name).join(', '),
    sheetsUsed: used.map((s) => s.name),
    sheetsSkipped: skipped,
    sheetCount: sheets.length,
    delimiter: '',
    encoding: '',
    uncertainText: false,
    unterminatedQuotes: 0,
    warnings: [],
  }
}

/**
 * Read a file into { headers, rows } plus some facts about how it was read.
 * Throws IngestError with a message that can be shown to the user as is.
 */
export async function tableFromFile({ name, bytes, xlsxReader, pause }) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || [])
  const ext = extension(name)
  if (data.length === 0) throw new IngestError('This file is empty.')
  if (data.length > MAX_FILE_BYTES) throw new IngestError(TOO_LARGE_MESSAGE)

  // An old binary workbook, whatever it is called. A text file that only carries the .xls name is read as text.
  if (startsWith(data, [0xd0, 0xcf, 0x11, 0xe0])) {
    throw new IngestError('Old .xls workbooks are not supported. Open the file and save it as .xlsx or .csv.')
  }

  // The content decides, not the name: a workbook saved with a .csv name is still a workbook.
  if (looksLikeXlsx(data)) {
    const table = await tableFromWorkbook(data, { xlsxReader })
    if (ext && ext !== 'xlsx' && ext !== 'xlsm') table.warnings.push(`This file is named .${ext} but it is an Excel workbook, so it was read as one.`)
    return table
  }
  if (ext === 'xlsx' || ext === 'xlsm') {
    throw new IngestError('This file has an .xlsx name but is not an Excel workbook. If it is really a CSV, rename it to .csv.')
  }

  const binary = sniffBinary(data)
  if (binary) throw new IngestError(`This is ${binary}. ${NOT_A_SPREADSHEET}`)

  const decoded = decodeBytes(data)
  if (junkShare(decoded.text) > 0.02) throw new IngestError(`This file is not text. ${NOT_A_SPREADSHEET}`)
  if (looksLikeJson(decoded.text)) throw new IngestError('This is a JSON file, not a spreadsheet. Export the reviews as CSV or XLSX and upload that.')
  const markup = sniffMarkup(decoded.text)
  if (markup) throw new IngestError(`This is ${markup}, not a spreadsheet. Export the reviews as CSV or XLSX and upload that.`)

  const parsed = decoded.text.length > 2_000_000 ? await parseCsvAsync(decoded.text, { pause }) : parseCsv(decoded.text)
  const table = rowsToTable(parsed.rows)
  if (table.rows.length === 0) {
    throw new IngestError(table.headers.length ? 'This file has a header row but no data rows.' : 'This file has no rows of data.')
  }
  const warnings = []
  if (ext === 'xls') warnings.push('This file is named .xls but it holds plain text, so it was read as a CSV.')
  if (table.headers.length === 1 && looksLikeMarkdown(decoded.text)) {
    warnings.push('This looks like a notes file, not a spreadsheet export. It was read as one column, one line per review. Check the preview before you use the hooks.')
  }
  if (decoded.assumed && decoded.certain) {
    warnings.push(`This file is not UTF-8, so it was read as ${decoded.label}. If names or quotation marks look wrong, save it as "CSV UTF-8" and upload it again.`)
  }
  if (decoded.assumed && !decoded.certain) {
    warnings.push(
      `This file is not UTF-8 and its encoding could not be told for sure. It was read as ${decoded.label}. Sentences with accented letters, curly quotation marks or other special characters are kept out of quotes, because they may be wrong. Save the file as "CSV UTF-8" and upload it again to use them.`,
    )
  }
  if (decoded.replacements > 0) {
    warnings.push(
      `${decoded.replacements.toLocaleString('en-US')} ${decoded.replacements === 1 ? 'character' : 'characters'} in this file could not be read and ${decoded.replacements === 1 ? 'shows' : 'show'} as \uFFFD. Sentences that contain one are not used as quotes. Saving the file as "CSV UTF-8" usually fixes this.`,
    )
  }
  if (parsed.unterminatedQuotes > 0) {
    warnings.push(
      `${parsed.unterminatedQuotes === 1 ? 'A quotation mark was' : `${parsed.unterminatedQuotes.toLocaleString('en-US')} quotation marks were`} opened and never closed, so ${parsed.unterminatedQuotes === 1 ? 'that cell was' : 'those cells were'} ended at the end of the line. Check the rows near ${parsed.unterminatedQuotes === 1 ? 'it' : 'them'}: the file may be damaged.`,
    )
  }
  return {
    ...table,
    kind: 'csv',
    sheet: '',
    sheetsUsed: [],
    sheetsSkipped: [],
    sheetCount: 1,
    delimiter: parsed.delimiter,
    encoding: decoded.encoding === 'utf-8' ? '' : decoded.label,
    // Set when the encoding was a guess that could be wrong: non ASCII text is then not quoted.
    uncertainText: decoded.assumed && !decoded.certain,
    unterminatedQuotes: parsed.unterminatedQuotes,
    warnings,
  }
}
