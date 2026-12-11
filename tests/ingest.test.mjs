// Messy uploads: headers, encodings, files that are not spreadsheets, damaged CSV, workbooks.
// The files in tests/fixtures/qa are the ones the QA critic used to break the first build.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tableFromFile, decodeBytes, sniffBinary, IngestError, MAX_FILE_BYTES, TOO_LARGE_MESSAGE } from '../src/lib/ingest.js'
import { detectColumns, extractReviews, mineReviews, buildReviewHooks, quotedSpans } from '../src/lib/reviews.js'
import { readBytes, realTaxonomy } from './helpers.mjs'

const fixture = (name) => readBytes(`tests/fixtures/qa/${name}`)
const bytesOf = (text) => new TextEncoder().encode(text)
const load = (name, as = name) => tableFromFile({ name: as, bytes: fixture(name) })

async function loadWorkbook(name, as = name) {
  const { default: readWorkbook } = await import('read-excel-file/node')
  return tableFromFile({ name: as, bytes: fixture(name), xlsxReader: (buffer) => readWorkbook(Buffer.from(buffer)) })
}

function reviewsOf(table) {
  const mapping = detectColumns(table.headers, table.rows)
  return { mapping, ...extractReviews(table, mapping) }
}

/* ───────────── QA-02 header detection ───────────── */

for (const name of ['32-survey-long-header.csv', '32b-survey-header-statement.csv']) {
  test(`QA-02 ${name}: a long survey question is the header, never a customer quote`, async () => {
    const table = await load(name)
    assert.equal(table.hadHeader, true)
    assert.equal(table.headers.length, 3)
    const question = table.headers[2]
    assert.ok(question.length > 60, 'the long question is kept as the column name')
    const { mapping, reviews } = reviewsOf(table)
    assert.equal(mapping.text, 2)
    assert.equal(mapping.rating, 1)
    assert.ok(reviews.length >= 3)
    assert.ok(reviews.every((r) => !r.text.includes(question)), 'the question is not counted as a review')
    assert.ok(reviews.every((r) => r.rating !== null), 'ratings are read from the stars column')
    const taxonomy = realTaxonomy()
    const { hooks } = buildReviewHooks(mineReviews(reviews, taxonomy), taxonomy)
    assert.ok(hooks.length > 0)
    for (const hook of hooks) {
      assert.ok(!question.includes(hook.quote), 'no hook is built on the brand\'s own question')
      for (const span of quotedSpans(hook.text)) assert.ok(!question.includes(span))
    }
  })
}

test('QA-02 a 200 column export keeps its header row', async () => {
  const table = await load('29-wide-200-columns.csv')
  assert.equal(table.hadHeader, true)
  assert.equal(table.headers.length, 200)
  assert.ok(table.headers.every((h) => !/^Column \d+$/.test(h)), 'real column names, not placeholders')
  const { mapping } = reviewsOf(table)
  assert.ok(mapping.text >= 0)
  assert.ok(table.headers[mapping.text].length > 60, 'the long header names the review column')
  assert.ok(reviewsOf(table).reviews.every((r) => r.text !== table.headers[mapping.text]))
})

test('QA-02 a file with no header row still keeps its first review', async () => {
  const table = await load('10b-no-header.csv')
  assert.equal(table.hadHeader, false)
  assert.deepEqual(table.headers.slice(0, 2), ['Column 1', 'Column 2'])
  const { reviews } = reviewsOf(table)
  assert.match(reviews[0].text, /^I used to dread dark receptions/)
  const useless = await load('10-useless-header.csv')
  assert.equal(useless.hadHeader, true)
  assert.equal(reviewsOf(useless).reviews.length, reviews.length)
})

/* ───────────── QA-03 encoding ───────────── */

test('QA-03 Windows 1252 bytes are decoded, and the user is told', async () => {
  const table = await load('23-cp1252.csv')
  assert.equal(table.encoding, 'Windows 1252')
  assert.ok(table.warnings.some((w) => /not UTF-8/.test(w) && /Windows 1252/.test(w)))
  const all = table.rows.flat().join(' ')
  assert.ok(!all.includes('�'), 'no replacement characters')
  assert.ok(/[’“”é–]/.test(all), 'curly quotes and accents survive')
  const { reviews, damaged } = reviewsOf(table)
  assert.equal(damaged, 0)
  assert.ok(reviews.length >= 3)
})

test('QA-03 UTF-16 is read with and without a byte order mark', async () => {
  const withBom = await load('23b-utf16le-bom.csv')
  const noBom = await load('23c-utf16le-nobom.csv')
  assert.deepEqual(noBom.headers, withBom.headers)
  assert.deepEqual(noBom.rows, withBom.rows)
  assert.ok(withBom.rows.length >= 3)
  assert.ok(!withBom.headers.join('').includes('\u0000'))
  assert.match(noBom.encoding, /UTF-16/)
  assert.ok(noBom.warnings.some((w) => /UTF-16/.test(w)), 'an encoding that was guessed is named')

  const text = 'id,comment\n1,Quick to swap between the grid and the sphere.\n'
  const big = new Uint8Array(2 + text.length * 2)
  big[0] = 0xfe
  big[1] = 0xff
  for (let i = 0; i < text.length; i++) big[3 + i * 2] = text.charCodeAt(i)
  assert.deepEqual((await tableFromFile({ name: 'be.csv', bytes: big })).headers, ['id', 'comment'])
})

test('QA-03 decodeBytes: UTF-8 stays UTF-8, with or without a BOM', () => {
  const plain = decodeBytes(bytesOf('a,b\n1,café “quoted”\n'))
  assert.equal(plain.encoding, 'utf-8')
  assert.equal(plain.assumed, false)
  assert.equal(plain.replacements, 0)
  assert.ok(plain.text.includes('café “quoted”'))
  const bom = decodeBytes(new Uint8Array([0xef, 0xbb, 0xbf, ...bytesOf('a,b\n')]))
  assert.equal(bom.encoding, 'utf-8')
  assert.equal(bom.text, 'a,b\n')
  const latin = decodeBytes(new Uint8Array([...bytesOf('It'), 0x92, ...bytesOf('s soft, caf'), 0xe9]))
  assert.equal(latin.assumed, true)
  assert.equal(latin.text, 'It’s soft, café')
})

test('QA-03 text that is already damaged is flagged and never quoted', async () => {
  const csv = [
    'review,rating',
    '"I used to dread receptions with black ceilings� and now I do not.",5',
    '"My old softbox took ten minutes and a lot of swearing.",5',
    '"The magnets hold the diffuser on in wind that used to destroy my umbrellas.",5',
  ].join('\n')
  const table = await tableFromFile({ name: 'damaged.csv', bytes: bytesOf(csv) })
  assert.ok(table.warnings.some((w) => /could not be read/.test(w)), table.warnings.join(' | '))
  const { reviews, damaged } = reviewsOf(table)
  assert.equal(damaged, 1)
  const taxonomy = realTaxonomy()
  const mined = mineReviews(reviews, taxonomy)
  assert.equal(mined.stats.damagedSentences, 1)
  const { hooks } = buildReviewHooks(mined, taxonomy)
  assert.ok(hooks.length >= 1)
  assert.ok(hooks.every((h) => !h.text.includes('�') && !h.quote.includes('�')))
  for (const theme of mined.themes) assert.ok(theme.quotes.every((q) => !q.text.includes('�')), 'not in the theme quotes either')
})

/* ───────────── QA-04 files that are not spreadsheets ───────────── */

test('QA-04 binary files are refused by their content, whatever they are called', async () => {
  const noise = new Uint8Array(20000)
  let seed = 7
  for (let i = 0; i < noise.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    noise[i] = seed & 0xff
  }
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...noise.slice(0, 4000)])
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...noise.slice(0, 4000)])
  const mp4 = new Uint8Array([0, 0, 0, 0x20, ...bytesOf('ftypisom'), ...noise.slice(0, 4000)])
  await assert.rejects(tableFromFile({ name: 'reviews.csv', bytes: png }), (e) => e instanceof IngestError && /PNG image/.test(e.message) && /does not look like a CSV or XLSX/.test(e.message))
  await assert.rejects(tableFromFile({ name: 'reviews.csv', bytes: jpeg }), /JPEG image/)
  await assert.rejects(tableFromFile({ name: 'reviews.tsv', bytes: mp4 }), /video or audio/)
  await assert.rejects(load('18e-pdf-renamed.csv'), /This is a PDF/)
  await assert.rejects(tableFromFile({ name: 'reviews.csv', bytes: noise }), /not text/)
  assert.equal(sniffBinary(bytesOf('Review,Rating\nGreat,5\n')), '')
})

test('QA-04 JSON gets its own message', async () => {
  await assert.rejects(load('18f-json.csv'), (e) => e instanceof IngestError && /JSON file, not a spreadsheet/.test(e.message))
  await assert.rejects(tableFromFile({ name: 'export.csv', bytes: bytesOf('  {"reviews": [{"text": "Great, fast and soft."}]}') }), /JSON/)
  // A review that merely starts with a bracket is still a CSV.
  const table = await tableFromFile({ name: 'ok.csv', bytes: bytesOf('review,rating\n"[edit] I used to dread receptions, now I do not.",5\n') })
  assert.equal(table.rows.length, 1)
})

test('QA-04 and QA-29 a workbook named .csv is read as a workbook; other zips are refused', async () => {
  const table = await loadWorkbook('22-xlsx-renamed.csv')
  assert.equal(table.kind, 'xlsx')
  assert.ok(table.rows.length >= 20)
  assert.ok(table.warnings.some((w) => /named \.csv/.test(w) && /Excel workbook/.test(w)))
  assert.ok(reviewsOf(table).reviews.length >= 20)
  await assert.rejects(tableFromFile({ name: '22d-zip-not-xlsx.xlsx', bytes: fixture('22d-zip-not-xlsx.xlsx') }), /not an Excel workbook/)
})

test('QA-29 old .xls: the binary kind is refused, a text file with that name is read', async () => {
  await assert.rejects(load('19-old.xls'), /\.xls workbooks are not supported/)
  await assert.rejects(load('19-old.xls', 'renamed.csv'), /\.xls workbooks are not supported/)
  const table = await load('19b-csv-named.xls')
  assert.equal(table.kind, 'csv')
  assert.ok(table.rows.length >= 20)
  assert.ok(table.warnings.some((w) => /named \.xls/.test(w)))
})

test('QA-06 the size limit is a number the UI can check before it reads the file', async () => {
  assert.equal(MAX_FILE_BYTES, 25 * 1024 * 1024)
  assert.match(TOO_LARGE_MESSAGE, /25 MB/)
  await assert.rejects(tableFromFile({ name: 'huge.csv', bytes: new Uint8Array(MAX_FILE_BYTES + 1) }), (e) => e instanceof IngestError && e.message === TOO_LARGE_MESSAGE)
})

/* ───────────── QA-05 unterminated quote ───────────── */

test('QA-05 a quote that never closes costs one cell, not the rest of the file', async () => {
  const table = await load('24-unterminated-quote.csv')
  assert.equal(table.unterminatedQuotes, 1)
  assert.ok(table.warnings.some((w) => /opened and never closed/.test(w)))
  assert.ok(table.rows.length >= 38, `kept ${table.rows.length} rows`)
  const { reviews } = reviewsOf(table)
  assert.ok(reviews.every((r) => r.text.length < 400), 'no review swallowed the rows after it')
})

test('QA-05 stray inch marks inside unquoted cells are left alone', async () => {
  const table = await load('24b-stray-inch-quotes.csv')
  assert.equal(table.unterminatedQuotes, 0)
  assert.deepEqual(table.warnings, [])
  assert.match(table.rows[0][2], /^My 5" softbox was a pain and the 7" one was worse/)
})

/* ───────────── QA-08 and QA-09 workbooks ───────────── */

test('QA-08 title rows and blank rows above the header are set aside', async () => {
  const table = await loadWorkbook('21-merged-leading-rows.xlsx')
  assert.equal(table.hadHeader, true)
  assert.ok(table.headers.every((h) => !/^Column \d+$/.test(h)), table.headers.join(' | '))
  assert.ok(table.titleRows.length >= 1, 'the title is reported, not mined')
  const { mapping, reviews } = reviewsOf(table)
  assert.equal(reviews.length, 24)
  assert.ok(reviews.every((r) => r.text.split(/\s+/).length > 3), 'the header word is not counted as a review')
  assert.match(table.headers[mapping.text], /review/i)
  const offset = await loadWorkbook('21b-offset-table.xlsx')
  assert.equal(offset.hadHeader, true)
  assert.equal(reviewsOf(offset).reviews.length, 24)
})

test('QA-08 the same works for a CSV export with a title line', async () => {
  const csv = ['Customer feedback export,,', 'Generated 3 March 2025,,', ',,', 'Date,Stars,Review', '2025-03-01,5,I used to dread dark receptions with no ceiling to bounce off.', '2025-03-02,4,"Swapping modifiers takes about two seconds, which saved my first dance coverage."', '2025-03-03,5,My old softbox took ten minutes and a lot of swearing.'].join('\n')
  const table = await tableFromFile({ name: 'export.csv', bytes: bytesOf(csv) })
  assert.deepEqual(table.headers, ['Date', 'Stars', 'Review'])
  assert.equal(table.rows.length, 3)
  assert.ok(table.titleRows.some((t) => /Customer feedback export/.test(t)))
})

test('QA-09 sheets with the same columns are mined together and the rest are named', async () => {
  const two = await loadWorkbook('20b-two-review-sheets.xlsx')
  assert.equal(two.sheetsUsed.length, 2)
  assert.equal(two.sheet, two.sheetsUsed.join(', '))
  assert.equal(reviewsOf(two).reviews.length, 48)

  const mixed = await loadWorkbook('20-multi-sheet.xlsx')
  assert.equal(mixed.sheetCount, 4)
  assert.equal(mixed.sheetsUsed.length, 1)
  assert.equal(mixed.sheetsSkipped.length, 3)
  assert.equal(mixed.sheetsUsed.length + mixed.sheetsSkipped.length, mixed.sheetCount, 'every sheet is accounted for')
  for (const skipped of mixed.sheetsSkipped) assert.ok(['empty', 'no review text', 'different columns'].includes(skipped.reason))
  assert.ok(mixed.sheetsSkipped.some((s) => s.reason === 'empty'))
})

test('QA-09 a review sheet with other columns is skipped with a reason, and columns are lined up by name', async () => {
  const reader = async () => [
    { sheet: '2024', data: [['Stars', 'Review'], [5, 'I used to dread dark receptions with no ceiling to bounce off.'], [4, 'My old softbox took ten minutes and a lot of swearing.']] },
    { sheet: '2025', data: [['Review', 'Stars'], ['The magnets hold the diffuser on in wind that used to destroy my umbrellas.', 5]] },
    { sheet: 'Survey', data: [['Name', 'What would you change?'], ['Ana', 'I wish the pouch was bigger because my gels keep falling out of it.'], ['Ben', 'Nothing really, I use it at every single wedding I shoot now.']] },
  ]
  const table = await tableFromFile({ name: 'book.xlsx', bytes: new Uint8Array([0x50, 0x4b, 3, 4]), xlsxReader: reader })
  assert.deepEqual(table.sheetsUsed, ['2024', '2025'])
  assert.deepEqual(table.sheetsSkipped, [{ name: 'Survey', reason: 'different columns' }])
  const stars = table.headers.indexOf('Stars')
  const review = table.headers.indexOf('Review')
  assert.deepEqual(table.rows.map((r) => r[stars]), ['5', '4', '5'])
  assert.match(table.rows[2][review], /^The magnets hold the diffuser/)
})
