import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EXPORT_COLUMNS, exportFilename, hookToRow, hooksToCsv, sourceLabel } from '../src/lib/exportHooks.js'
import { parseCsv } from '../src/lib/csv.js'
import { indexTaxonomy } from '../src/lib/taxonomy.js'
import { createStore, looksLikeAnthropicKey, maskKey, STORAGE_KEYS } from '../src/lib/storage.js'
import { looksLikeXlsx, normalizeSheetRows, readXlsxSheets } from '../src/lib/xlsx.js'
import { fixtureTaxonomy, hook, readBytes } from './helpers.mjs'

const index = () => indexTaxonomy(fixtureTaxonomy())

test('export columns are the documented ones, in order', () => {
  assert.deepEqual(EXPORT_COLUMNS, ['hook', 'source', 'persona', 'angle', 'pain point', 'format', 'tone', 'product', 'score', 'needs proof', 'original quote', 'theme'])
})

test('a library hook exports labels, not ids', () => {
  const row = hookToRow(hook('Why does your softbox need a crew?', { personas: ['p-wedding', 'p-sports'], product: 'MagBox', score: 9, needsProof: true }), index())
  assert.deepEqual(row, ['Why does your softbox need a crew?', 'Library', 'Wedding; Sports', 'Speed on Set', 'Setup eats the shoot', 'Question', 'Bold', 'MagBox', 9, 'yes', '', ''])
})

test('source labels cover library, AI and both kinds of review hook', () => {
  assert.equal(sourceLabel({ source: 'library' }), 'Library')
  assert.equal(sourceLabel({}), 'Library')
  assert.equal(sourceLabel({ source: 'ai' }), 'AI')
  assert.equal(sourceLabel({ source: 'review' }), 'Review sourced')
  assert.equal(sourceLabel({ source: 'review', ai: true }), 'Review sourced (AI)')
})

test('a review hook exports its original quote and theme, and blanks stay blank', () => {
  const row = hookToRow({ text: '"It just works"', source: 'review', personas: [], angle: '', painPoint: '', format: 'f-testimonial', tone: '', product: '', score: null, needsProof: true, quote: 'It just works, every single time.', theme: 'Consistent results' }, index())
  assert.deepEqual(row, ['"It just works"', 'Review sourced', '', '', '', 'Testimonial', '', '', '', 'yes', 'It just works, every single time.', 'Consistent results'])
})

test('unknown ids fall back to the raw id instead of crashing', () => {
  const row = hookToRow(hook('A line', { angle: 'gone-angle', personas: ['gone-persona'] }), index())
  assert.equal(row[2], 'gone-persona')
  assert.equal(row[3], 'gone-angle')
})

test('the CSV round trips through the parser with commas, quotes and newlines intact', () => {
  const hooks = [
    hook('Fast, easy, "awesome"'),
    { text: '"I said: wow"', source: 'review', personas: [], quote: 'I said: wow,\nand I meant it. "Really."', theme: 'Word of mouth', needsProof: true },
    hook('Línea con acentos y emoji 🔥'),
  ]
  const csv = hooksToCsv(hooks, index())
  assert.ok(csv.includes('\r\n'), 'rows end in CRLF so Excel is happy')
  const { rows } = parseCsv(csv)
  assert.equal(rows.length, 4)
  assert.deepEqual(rows[0], EXPORT_COLUMNS)
  assert.equal(rows[1][0], 'Fast, easy, "awesome"')
  assert.equal(rows[2][0], '"I said: wow"')
  assert.equal(rows[2][10], 'I said: wow,\nand I meant it. "Really."')
  assert.equal(rows[2][11], 'Word of mouth')
  assert.equal(rows[3][0], 'Línea con acentos y emoji 🔥')
  for (const row of rows) assert.equal(row.length, EXPORT_COLUMNS.length)
})

test('cells that would run as spreadsheet formulas are neutralised with a single quote', () => {
  const dangerous = ['=HYPERLINK("http://evil.example","click")', '+1+1', '-2+3', '@SUM(A1:A2)', '  =cmd|calc', '\t=1+1']
  const hooks = dangerous.map((text) => ({ text, source: 'review', personas: [], quote: text, theme: text }))
  const { rows } = parseCsv(hooksToCsv(hooks, index()))
  rows.slice(1).forEach((row, i) => {
    for (const col of [0, 10, 11]) {
      assert.equal(row[col], `'${dangerous[i]}`, `column ${col} of row ${i} is prefixed`)
    }
  })
  // Ordinary text is left alone, including a dash or an at sign in the middle.
  const safe = parseCsv(hooksToCsv([hook('Snap on - shoot @ the reception = done')], index())).rows[1][0]
  assert.equal(safe, 'Snap on - shoot @ the reception = done')
})

test('numbers and booleans export as plain values', () => {
  const { rows } = parseCsv(hooksToCsv([hook('Line', { score: 7, needsProof: false })], index()))
  assert.equal(rows[1][8], '7')
  assert.equal(rows[1][9], 'no')
})

test('an empty list still exports the header row', () => {
  const { rows } = parseCsv(hooksToCsv([], index()))
  assert.deepEqual(rows, [EXPORT_COLUMNS])
})

test('export file names carry the list name and the date', () => {
  assert.equal(exportFilename('favorites', new Date('2026-03-04T12:00:00Z')), 'magmod-hooks-favorites-2026-03-04.csv')
})

/* ───────────── storage ───────────── */

function fakeBackend({ failWrites = false, failReads = false } = {}) {
  const data = new Map()
  return {
    data,
    getItem: (k) => {
      if (failReads) throw new Error('blocked')
      return data.has(k) ? data.get(k) : null
    },
    setItem: (k, v) => {
      if (failWrites) throw new Error('quota')
      data.set(k, String(v))
    },
    removeItem: (k) => data.delete(k),
  }
}

test('the store reads and writes strings and JSON', () => {
  const backend = fakeBackend()
  const store = createStore(backend)
  assert.equal(store.getString('missing'), '')
  assert.deepEqual(store.getJson('missing', []), [])
  assert.equal(store.setString(STORAGE_KEYS.apiKey, 'sk-ant-abc'), true)
  assert.equal(backend.data.get(STORAGE_KEYS.apiKey), 'sk-ant-abc')
  store.setJson(STORAGE_KEYS.favorites, [{ id: 'h1' }])
  assert.deepEqual(store.getJson(STORAGE_KEYS.favorites, []), [{ id: 'h1' }])
  store.remove(STORAGE_KEYS.apiKey)
  assert.equal(store.getString(STORAGE_KEYS.apiKey), '')
  assert.equal(backend.data.has(STORAGE_KEYS.apiKey), false)
})

test('corrupt JSON and blocked storage never throw', () => {
  const backend = fakeBackend()
  backend.data.set('k', '{not json')
  assert.deepEqual(createStore(backend).getJson('k', ['fallback']), ['fallback'])
  backend.data.set('n', 'null')
  assert.deepEqual(createStore(backend).getJson('n', []), [])

  const full = createStore(fakeBackend({ failWrites: true }))
  assert.equal(full.setJson('k', [1]), false, 'the caller is told the write did not stick')

  const blocked = createStore(fakeBackend({ failReads: true, failWrites: true }))
  blocked.setString('k', 'v')
  assert.equal(blocked.getString('k'), 'v', 'falls back to memory for the session')

  const none = createStore(null)
  none.setJson('k', { a: 1 })
  assert.deepEqual(none.getJson('k', null), { a: 1 })
})

test('storage keys are namespaced to this app', () => {
  for (const key of Object.values(STORAGE_KEYS)) assert.match(key, /^magmod-hook-lab:/)
})

test('maskKey never shows the middle of a key', () => {
  const key = 'sk-ant-api03-SECRETSECRETSECRETSECRET-wxyz'
  const masked = maskKey(key)
  assert.ok(masked.startsWith('sk-ant-'))
  assert.ok(masked.endsWith('wxyz'))
  assert.ok(!masked.includes('SECRET'))
  assert.ok(masked.length < key.length)
  assert.equal(maskKey(''), '')
  assert.ok(!maskKey('shortkey1').includes('ortkey'))
})

test('looksLikeAnthropicKey is a format check only', () => {
  assert.equal(looksLikeAnthropicKey('sk-ant-api03-abcdefghijklmnop'), true)
  assert.equal(looksLikeAnthropicKey('  sk-ant-api03-abcdefghijklmnop  '), true)
  assert.equal(looksLikeAnthropicKey('sk-proj-abcdefghijklmnop'), false)
  assert.equal(looksLikeAnthropicKey(''), false)
})

/* ───────────── xlsx helpers ───────────── */

test('normalizeSheetRows turns every cell into a trimmed string', () => {
  const rows = normalizeSheetRows([
    ['Review', 'Rating', 'Date', 'Verified'],
    ['  Great light  ', 5, new Date(Date.UTC(2026, 0, 15)), true],
    [null, undefined, '', false],
  ])
  assert.deepEqual(rows[1].slice(0, 2), ['Great light', '5'])
  assert.match(rows[1][2], /2026-01-15/)
  assert.equal(typeof rows[1][3], 'string')
  assert.deepEqual(rows[2].slice(0, 3), ['', '', ''])
})

test('looksLikeXlsx checks the zip signature', () => {
  assert.equal(looksLikeXlsx(readBytes('public/samples/sample-reviews.xlsx')), true)
  assert.equal(looksLikeXlsx(readBytes('public/samples/sample-reviews.csv')), false)
  assert.equal(looksLikeXlsx(new Uint8Array([])), false)
  // A CSV whose first column is named "PK" starts with the same two letters as a zip.
  assert.equal(looksLikeXlsx(new TextEncoder().encode('PK,rating,review\n1,5,Soft light every time.\n')), false)
  assert.equal(looksLikeXlsx(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00])), true)
})

test('readXlsxSheets reports a readable error for a corrupt workbook', async () => {
  const reader = async () => {
    throw new Error('zip: bad central directory')
  }
  await assert.rejects(readXlsxSheets(new ArrayBuffer(8), { reader }), (e) => /could not be read as an Excel workbook/.test(e.message) && !/zip: bad/.test(e.message))
})
