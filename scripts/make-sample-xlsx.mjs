#!/usr/bin/env node
// Builds the XLSX twins of the sample CSV files so the Excel import path can be demoed and tested.
//
//   public/samples/sample-reviews.csv      -> public/samples/sample-reviews.xlsx
//   tests/fixtures/odd-header-reviews.csv  -> tests/fixtures/odd-header-reviews.xlsx
//
// The reviews are SYNTHETIC demo data written for this project. They are not real customer reviews.
// Run with: npm run samples. Running it twice gives byte for byte the same files.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import writeExcelFile from 'write-excel-file/node'
import { parseCsvTable } from '../src/lib/csv.js'
import { pinZipDates } from './zip-dates.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const NUMERIC_HEADERS = new Set(['rating', 'stars', 'helpful votes', 'respondent'])

function toSheetData(csvPath) {
  const table = parseCsvTable(fs.readFileSync(csvPath, 'utf8'))
  const numeric = table.headers.map((h) => NUMERIC_HEADERS.has(h.toLowerCase()))
  const body = table.rows.map((row) =>
    row.map((cell, i) => {
      if (cell === '') return null
      if (numeric[i] && /^-?\d+(\.\d+)?$/.test(cell)) return Number(cell)
      return cell
    }),
  )
  return { data: [table.headers, ...body], rows: body.length }
}

async function convert(csvRelative, xlsxRelative, sheetName, extraSheets = []) {
  const source = path.join(root, csvRelative)
  const target = path.join(root, xlsxRelative)
  const { data, rows } = toSheetData(source)
  const built = await writeExcelFile([{ data, sheet: sheetName }, ...extraSheets]).toBuffer()
  // Pin the file times inside the archive so the same CSV always gives the same bytes.
  const bytes = Buffer.from(pinZipDates(built))
  const unchanged = fs.existsSync(target) && Buffer.compare(fs.readFileSync(target), bytes) === 0
  if (!unchanged) fs.writeFileSync(target, bytes)
  console.log(`${xlsxRelative}: ${rows} rows${unchanged ? ' (unchanged)' : ''}`)
}

await convert('public/samples/sample-reviews.csv', 'public/samples/sample-reviews.xlsx', 'Reviews', [
  {
    sheet: 'About',
    data: [['Note'], ['Synthetic demo data written for MagMod Hook Lab. These are not real customer reviews.']],
  },
])
await convert('tests/fixtures/odd-header-reviews.csv', 'tests/fixtures/odd-header-reviews.xlsx', 'Survey export')
