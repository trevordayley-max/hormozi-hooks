#!/usr/bin/env node
// Builds the XLSX twins of the sample CSV files so the Excel import path can be demoed and tested.
//
//   public/samples/sample-reviews.csv      -> public/samples/sample-reviews.xlsx
//   tests/fixtures/odd-header-reviews.csv  -> tests/fixtures/odd-header-reviews.xlsx
//
// The reviews are SYNTHETIC demo data written for this project. They are not real customer reviews.
// Run with: npm run samples

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import writeExcelFile from 'write-excel-file/node'
import { parseCsvTable } from '../src/lib/csv.js'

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
  await writeExcelFile([{ data, sheet: sheetName }, ...extraSheets]).toFile(target)
  console.log(`${xlsxRelative}: ${rows} rows`)
}

await convert('public/samples/sample-reviews.csv', 'public/samples/sample-reviews.xlsx', 'Reviews', [
  {
    sheet: 'About',
    data: [['Note'], ['Synthetic demo data written for MagMod Hook Lab. These are not real customer reviews.']],
  },
])
await convert('tests/fixtures/odd-header-reviews.csv', 'tests/fixtures/odd-header-reviews.xlsx', 'Survey export')
