// XLSX reading. The parser library is loaded on demand (dynamic import) so it never weighs on
// the first page load. Cell values are normalised to strings so the rest of the pipeline treats
// CSV and XLSX input the same way.

/** Convert one worksheet (rows of mixed cell values) to rows of strings. */
export function normalizeSheetRows(rows) {
  return (rows || []).map((row) =>
    (row || []).map((cell) => {
      if (cell === null || cell === undefined) return ''
      if (cell instanceof Date) return Number.isNaN(cell.getTime()) ? '' : cell.toISOString().slice(0, 10)
      if (typeof cell === 'boolean') return cell ? 'TRUE' : 'FALSE'
      return String(cell).trim()
    }),
  )
}

/** XLSX files are zip archives, which always start with the bytes "PK". */
export function looksLikeXlsx(bytes) {
  return Boolean(bytes && bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b)
}

/**
 * Read every sheet of an .xlsx file. `input` is a File, Blob or ArrayBuffer in the browser.
 * Returns [{ name, rows }] with rows as arrays of strings. Throws a plain Error with a readable
 * message when the file is not a valid workbook.
 */
export async function readXlsxSheets(input, { reader } = {}) {
  let readWorkbook = reader
  if (!readWorkbook) {
    const module = await import('read-excel-file/browser')
    // Single threaded mode: no worker script to host, and review files are small.
    readWorkbook = (file) => module.default(file, { worker: false })
  }
  let sheets
  try {
    sheets = await readWorkbook(input)
  } catch (error) {
    const wrapped = new Error('This file could not be read as an Excel workbook. Save it as .xlsx or .csv and try again.')
    wrapped.cause = error
    throw wrapped
  }
  return (sheets || []).map((s) => ({ name: s.sheet ?? s.name ?? '', rows: normalizeSheetRows(s.data) }))
}
