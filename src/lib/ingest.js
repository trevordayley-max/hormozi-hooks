// Turn an uploaded file (CSV, TSV or XLSX) into a table of strings, with readable errors for
// everything else. No DOM access here: the caller passes the file name and its bytes.

import { parseCsv, rowsToTable } from './csv.js'
import { readXlsxSheets, looksLikeXlsx } from './xlsx.js'
import { detectColumns } from './reviews.js'

export const MAX_FILE_BYTES = 25 * 1024 * 1024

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

function decodeText(bytes) {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  return new TextDecoder('utf-8').decode(bytes)
}

function hasUtf16Bom(bytes) {
  return bytes.length >= 2 && ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))
}

function looksBinary(bytes) {
  // UTF-16 text is half zero bytes, so a byte order mark vouches for it.
  if (hasUtf16Bom(bytes)) return false
  const sample = bytes.subarray(0, 4000)
  let zeros = 0
  for (const b of sample) if (b === 0) zeros += 1
  return sample.length > 0 && zeros / sample.length > 0.1
}

/**
 * Read a file into { headers, rows } plus some facts about how it was read.
 * Throws IngestError with a message that can be shown to the user as is.
 */
export async function tableFromFile({ name, bytes, xlsxReader }) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || [])
  const ext = extension(name)
  if (data.length === 0) throw new IngestError('This file is empty.')
  if (data.length > MAX_FILE_BYTES) throw new IngestError('This file is larger than 25 MB. Export a smaller date range and try again.')

  const isOldExcel = data.length >= 4 && data[0] === 0xd0 && data[1] === 0xcf && data[2] === 0x11 && data[3] === 0xe0
  if (isOldExcel || ext === 'xls') {
    throw new IngestError('Old .xls workbooks are not supported. Open the file and save it as .xlsx or .csv.')
  }

  if (ext === 'xlsx' || ext === 'xlsm' || (looksLikeXlsx(data) && ext !== 'csv' && ext !== 'tsv' && ext !== 'txt')) {
    if (!looksLikeXlsx(data)) throw new IngestError('This file has an .xlsx name but is not an Excel workbook. If it is really a CSV, rename it to .csv.')
    let sheets
    try {
      sheets = await readXlsxSheets(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), { reader: xlsxReader })
    } catch (error) {
      throw new IngestError(error.message)
    }
    const tables = sheets.map((sheet) => ({ sheet: sheet.name, table: rowsToTable(sheet.rows) })).filter((t) => t.table.rows.length > 0)
    if (tables.length === 0) throw new IngestError('This workbook has no rows of data.')
    // Use the sheet whose best column looks most like review text. Falls back to the first sheet.
    let chosen = tables[0]
    let bestScore = -Infinity
    for (const candidate of tables) {
      const detected = detectColumns(candidate.table.headers, candidate.table.rows)
      if (detected.text < 0) continue
      const score = detected.columns[detected.text].textScore + Math.min(candidate.table.rows.length, 50) / 50
      if (score > bestScore) {
        bestScore = score
        chosen = candidate
      }
    }
    return { ...chosen.table, kind: 'xlsx', sheet: chosen.sheet, sheetCount: sheets.length, delimiter: '' }
  }

  if (looksLikeXlsx(data) || looksBinary(data)) {
    throw new IngestError('This does not look like a CSV or XLSX file. Upload a spreadsheet export of your reviews.')
  }
  const text = decodeText(data)
  const { rows, delimiter } = parseCsv(text)
  const table = rowsToTable(rows)
  if (table.rows.length === 0) {
    throw new IngestError(table.headers.length ? 'This file has a header row but no data rows.' : 'This file has no rows of data.')
  }
  return { ...table, kind: 'csv', sheet: '', sheetCount: 1, delimiter }
}
