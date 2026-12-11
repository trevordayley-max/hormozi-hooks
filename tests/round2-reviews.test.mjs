// Round two of QA, review ingestion and mining: what was left of QA-01, QA-02, QA-04, QA-07 and
// QA-08, and the new findings QA-32, QA-33, QA-34, QA-36 and QA-37. The files in tests/fixtures/qa
// whose names start with "v" or "q" are the ones the QA critic wrote for round two.
//
// The rule most of these tests hold: text that is not a customer's intact words never appears in
// quotation marks as customer words. Where detection is uncertain, the quote is skipped.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tableFromFile, decodeBytes, sniffBinary, IngestError } from '../src/lib/ingest.js'
import { parseCsv, parseCsvTable, detectDelimiter, judgeHeaderRow, rowsToTable, countTitleRows, MAX_QUOTED_LINE_BREAKS } from '../src/lib/csv.js'
import {
  detectColumns,
  extractReviews,
  mineReviews,
  buildReviewHooks,
  quotedSpans,
  standaloneSpan,
  quoteQuality,
  looksGarbled,
  REVIEW_HOOK_BAR,
} from '../src/lib/reviews.js'
import { CONCEPTS } from '../src/lib/reviewLexicon.js'
import { read, readBytes, realTaxonomy } from './helpers.mjs'

const taxonomy = realTaxonomy()
const fixture = (name) => readBytes(`tests/fixtures/qa/${name}`)
const bytesOf = (text) => new TextEncoder().encode(text)
const REPLACEMENT = String.fromCodePoint(0xfffd)
const NON_ASCII = /[^\x00-\x7f]/

/** Everything the Reviews tab does with a file: read, map columns, extract, mine, build hooks. */
async function run(name, { bytes = fixture(name), options } = {}) {
  const table = await tableFromFile({ name, bytes })
  return mineTable(table, options)
}

async function runWorkbook(name) {
  const { default: readWorkbook } = await import('read-excel-file/node')
  const table = await tableFromFile({ name, bytes: fixture(name), xlsxReader: (buffer) => readWorkbook(Buffer.from(buffer)) })
  return mineTable(table)
}

function mineTable(table, options) {
  const mapping = detectColumns(table.headers, table.rows)
  const extracted = extractReviews(table, mapping)
  const mined = mineReviews(extracted.reviews, taxonomy)
  return { table, mapping, ...extracted, mined, built: buildReviewHooks(mined, taxonomy, options) }
}

function fromRows(rows, options) {
  const reviews = rows.map(([text, rating], i) => ({ id: i, row: i, text, rating: rating ?? null, product: '' }))
  const mined = mineReviews(reviews, taxonomy)
  return { reviews, mined, built: buildReviewHooks(mined, taxonomy, options) }
}

/** Every piece of text a hook card would show in quotation marks or as the original quote. */
const shownWords = (built) => built.hooks.flatMap((h) => [h.quote, ...quotedSpans(h.text)])
const themeByLabel = (mined, label) => mined.themes.find((t) => t.label === label)
const grade = (sentence) => {
  const cut = standaloneSpan(sentence, { contextNamesThing: true })
  return cut ? quoteQuality(cut.span, cut).score : 0
}

/** Each quote is a slice of the review it is shown under, and so is every span in quotation marks. */
function assertExactSlices(result) {
  for (const hook of result.built.hooks) {
    const review = result.reviews.find((r) => r.id === hook.reviewId)
    assert.ok(review, 'the hook points at a review')
    assert.ok(review.text.includes(hook.quote), `not a slice of its review: ${hook.quote}`)
    for (const span of quotedSpans(hook.text)) assert.ok(hook.quote.includes(span), `"${span}" is not a slice of: ${hook.quote}`)
  }
}

const SIX_REVIEWS = [
  ['5', 'I used to dread dark receptions with no ceiling to bounce off. Now I snap the sphere on and the light looks soft every time.'],
  ['4', 'Swapping modifiers takes about two seconds, which saved my first dance coverage. I only wish the price was a little lower.'],
  ['5', 'The orange gel matched the tungsten room before the first frame. No more fixing mixed light in post.'],
  ['5', 'The magnets are strong and the grip stays on my flash through a twelve hour wedding.'],
  ['5', 'I was scared of flash for years. This kit made it simple, and now I am confident shooting indoors at night.'],
  ['4', 'It squashes flat in my bag and gives me big soft light in tiny apartments.'],
]

/* ───────────── QA-02 a prompt written as a statement, in a narrow file ───────────── */

for (const [name, columns, prompt] of [
  ['v02l-statement-prompt-two-columns.csv', 2, 'We would love to hear how the kit saved your first dance coverage last season'],
  ['v02m-statement-prompt-one-column.csv', 1, 'We would love to hear how the kit saved your first dance coverage last season'],
  ['v02a-single-col-statement.csv', 1, 'Your honest review of the product and how it changed the way you light a job this year'],
  ['v02e-first-person-prompt.csv', 2, 'My favorite thing about my MagMod kit and how I use it on a wedding day from start to finish'],
]) {
  test(`QA-02 ${name}: the brand's prompt is the column name, never a customer quote`, async () => {
    const result = await run(name)
    assert.equal(result.table.hadHeader, true)
    assert.equal(result.table.headers.length, columns)
    assert.equal(result.table.headers[result.mapping.text], prompt)
    if (columns === 2) {
      assert.equal(result.table.headers[result.mapping.rating], 'Stars')
      assert.ok(result.reviews.every((r) => r.rating !== null), 'ratings are read')
    }
    assert.ok(result.reviews.every((r) => r.text !== prompt), 'the prompt is not counted as a review')
    assert.ok(result.built.hooks.length > 0)
    for (const words of shownWords(result.built)) assert.ok(!prompt.includes(words) && !words.includes(prompt), words)
    assertExactSlices(result)
  })
}

test('QA-02 statement prompts are read as headers across narrow layouts, and reviews never are', () => {
  const prompts = [
    'We would love to hear how the kit saved your first dance coverage last season',
    'Your honest review of the product and how it changed the way you light a job this year',
    'Tell us about the last shoot where your MagMod kit made the difference',
    'Please describe your experience with the product in your own words',
    'Anything you would like to share about your order',
    'Let us know how your first wedding with the kit went',
  ]
  const layouts = [
    (cells) => cells.map(([, text]) => [text]),
    (cells) => cells.map(([stars, text]) => [stars, text]),
    (cells) => cells.map(([stars, text], i) => [i === 0 ? 'Name' : `Customer ${i}`, stars, text]),
    (cells) => cells.map(([stars, text], i) => [i === 0 ? 'Id' : String(1000 + i), text]),
  ]
  for (const prompt of prompts) {
    for (const [index, layout] of layouts.entries()) {
      const rows = layout([['Stars', prompt], ...SIX_REVIEWS])
      const verdict = judgeHeaderRow(rows[0], rows.slice(1))
      assert.equal(verdict.isHeader, true, `layout ${index}: ${prompt}`)
      const table = rowsToTable(rows)
      assert.equal(table.hadHeader, true)
      assert.equal(table.rows.length, SIX_REVIEWS.length)
    }
  }
  // The same files with no prompt: whichever review comes first, it stays a review.
  for (let shift = 0; shift < SIX_REVIEWS.length; shift += 1) {
    const rotated = [...SIX_REVIEWS.slice(shift), ...SIX_REVIEWS.slice(0, shift)]
    for (const [index, layout] of layouts.slice(0, 2).entries()) {
      const table = rowsToTable(layout(rotated))
      assert.equal(table.hadHeader, false, `layout ${index}, first row: ${rotated[0][1]}`)
      assert.equal(table.rows.length, SIX_REVIEWS.length)
    }
  }
})

for (const [name, first] of [
  ['v02h-no-header-short-first.csv', 'Love it.'],
  ['v02i-no-header-question-first.csv', 'Why did I wait so long to buy this?'],
]) {
  test(`QA-02 ${name}: a short or question first review is kept as a review, and the doubt is recorded`, async () => {
    const result = await run(name)
    assert.equal(result.table.hadHeader, false)
    assert.equal(result.reviews.length, 9)
    assert.equal(result.reviews[0].text, first)
    // It could be a column title, so it counts in the themes but is never put in quotation marks.
    assert.equal(result.table.headerDoubt, 'data')
    assert.equal(result.doubtful, 1)
    assert.equal(result.reviews[0].doubtful, true)
    assert.ok(result.built.hooks.every((h) => h.reviewId !== result.reviews[0].id))
    assert.ok(result.built.hooks.length >= 5, 'the rest of the file still gives hooks')
  })
}

test('QA-02 a first row that could be a prompt or a review is never quoted, whichever way it was read', () => {
  // The one prompt shape that cannot be told from a review in a one column file: first person, no stop.
  const prompt = 'My favorite thing about my MagMod kit and how I use it on a wedding day from start to finish'
  const table = parseCsvTable([prompt, ...SIX_REVIEWS.map(([, text]) => `"${text}"`)].join('\n'))
  assert.notEqual(table.headerDoubt, '', 'the doubt is recorded for the page to show')
  const result = mineTable(table)
  if (table.hadHeader) {
    assert.equal(result.reviews.length, SIX_REVIEWS.length)
  } else {
    assert.equal(result.reviews[0].text, prompt)
    assert.equal(result.reviews[0].doubtful, true)
    assert.equal(result.doubtful, 1)
  }
  assert.ok(result.built.hooks.length >= 4)
  for (const words of shownWords(result.built)) assert.ok(!prompt.includes(words), words)
})

test('QA-02 a clear first review in a clear file carries no doubt and can be quoted', async () => {
  for (const name of ['10b-no-header.csv', 'v04j-first-cell-ID3.csv', 'v08f-headerless-sparse-first.csv']) {
    const result = await run(name)
    assert.equal(result.table.hadHeader, false, name)
    assert.equal(result.table.headerDoubt, '', name)
    assert.equal(result.doubtful, 0, name)
  }
  const sample = mineTable(parseCsvTable(read('public/samples/sample-reviews.csv')))
  assert.equal(sample.table.headerDoubt, '')
})

/* ───────────── QA-08 title lines above a CSV table ───────────── */

const Q01_HEADERS = ['Order', 'Stars', 'Item', 'Comment']

test('QA-08 v08d: a CSV with title lines above the table keeps its columns', async () => {
  const result = await run('v08d-title-rows.csv')
  assert.equal(result.table.delimiter, ',')
  assert.deepEqual(result.table.headers, Q01_HEADERS)
  assert.deepEqual(result.table.titleRows, ['MagMod review export', 'Generated 2025-06-01 by the reviews app'])
  assert.equal(result.reviews.length, 24)
  assert.equal(result.table.headers[result.mapping.rating], 'Stars')
  assert.equal(result.table.headers[result.mapping.product], 'Item')
  assert.ok(result.reviews.every((r) => r.rating !== null && r.product))
  // The debris the critic saw in quotation marks: cells of a row run together.
  for (const words of shownWords(result.built)) assert.ok(!/^[A-Z]\d{3,},\d,/.test(words) && !/,\d,Mag/.test(words), words)
  assertExactSlices(result)
  // Same reviews, same hooks as the file with no title lines.
  const plain = await run('q01-fresh.csv')
  assert.deepEqual(result.built.hooks.map((h) => h.text), plain.built.hooks.map((h) => h.text))
})

test('QA-08 title lines: the delimiter is found below them, and prose is still one column', () => {
  const table = ['Order;Stars;Comment', 'A1;5;The magnets hold, even in wind', 'A2;4;"Fast to set up; faster to pack"', 'A3;5;Soft light, every time'].join('\n')
  assert.equal(detectDelimiter(`Export of reviews\nMade on Monday\n\n${table}`), ';')
  assert.equal(detectDelimiter(`Reviews\t2025\n${table}`), ';', 'a title line with a stray tab does not decide')
  // One review per line with commas in the prose: no table shows itself, so no split.
  const prose = [
    'What customers said',
    'I used to dread receptions, but not anymore, and that is the truth.',
    'Soft light, fast setup, no velcro.',
    'The magnets hold, the gels stay put, and my bag is lighter.',
    'Bought one, then two more, then the big kit.',
  ].join('\n')
  const parsed = parseCsvTable(prose)
  assert.equal(parsed.headers.length, 1)
  assert.equal(parsed.rows.length + (parsed.hadHeader ? 1 : 0), 5)
})

test('QA-08 v08b: title rows that fill two cells are set aside in a workbook', async () => {
  const result = await runWorkbook('v08b-title-two-cells-blank.xlsx')
  assert.deepEqual(result.table.headers, Q01_HEADERS)
  assert.equal(result.table.titleRows.length, 2)
  assert.match(result.table.titleRows[0], /Report: MagMod reviews Q2/)
  assert.equal(result.reviews.length, 24)
  assert.ok(result.reviews.every((r) => r.rating !== null))
})

test('QA-08 sparse first rows that carry reviews are data, not title lines', async () => {
  const withHeader = await run('v08e-sparse-first-rows-no-title.csv')
  assert.deepEqual(withHeader.table.headers, Q01_HEADERS)
  assert.equal(withHeader.table.titleRows.length, 0)
  assert.equal(withHeader.reviews.length, 24)

  const headerless = await run('v08f-headerless-sparse-first.csv')
  assert.equal(headerless.table.hadHeader, false)
  assert.equal(headerless.table.titleRows.length, 0)
  assert.equal(headerless.reviews.length, 24, 'the two reviews with no rating are kept')
  assert.match(headerless.reviews[0].text, /^Shot forty corporate headshots/)

  assert.equal(countTitleRows([['', 'A review with an empty first cell, long enough to be a sentence.'], ['5', 'Another one that reads like a customer.'], ['4', 'And a third review here.']]), 0)
  assert.equal(countTitleRows([['Review export'], [''], ['Stars', 'Review'], ['5', 'Soft light every time.'], ['4', 'Fast to set up.']]), 2)
})

test('QA-08 cells of a row run together are never offered as a quote', () => {
  assert.equal(standaloneSpan('A1017,4,MagGrid,My second shooter borrowed it at a barn wedding and I did not get it back until dessert.'), null)
  assert.equal(standaloneSpan('OTTO,5,Shot forty corporate headshots in a conference room with beige walls.'), null)
  assert.equal(standaloneSpan('1042;5;MagSphere;The light looks soft every time I shoot a dark reception.'), null)
  assert.equal(standaloneSpan('The light is <b>soft</b> and the magnets hold through a long wedding day.'), null)
  assert.equal(standaloneSpan('{"review": "The light is soft and the magnets hold through a wedding"}'), null)
  // Real sentences that start with a number or hold commas still pass.
  assert.ok(standaloneSpan('In 2019, I bought my first softbox, a cheap one, and it broke in a week.'))
  assert.ok(standaloneSpan('3 weddings in, I have not touched velcro or gaffer tape.'))
  // A one column reading of a table gives no quotes built on row debris.
  const rows = read('tests/fixtures/qa/q01-fresh.csv').split(/\r?\n/).filter(Boolean).slice(1)
  const debris = fromRows(rows.map((line) => [line]))
  for (const words of shownWords(debris.built)) assert.ok(!/^[A-Z]\d{3,},/.test(words), words)
})

/* ───────────── QA-34 unterminated quote edge cases ───────────── */

test('QA-34 v05b: one open quote on the last row is one quotation mark, not ten thousand', async () => {
  const result = await run('v05b-open-quote-last-row-crlf.csv')
  assert.equal(result.table.unterminatedQuotes, 1)
  assert.equal(result.reviews.length, 10)
  const warnings = result.table.warnings.filter((w) => /quotation mark/.test(w))
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /^A quotation mark was opened and never closed/)
  assert.ok(!/\d{2,}/.test(warnings[0]), warnings[0])

  const parsed = parseCsv('id,review\r\n1,fine\r\n2,"left open\r\n')
  assert.equal(parsed.unterminatedQuotes, 1)
  assert.deepEqual(parsed.rows.at(-1), ['2', 'left open'])
})

test('QA-34 v05d: a real cell with seventy line breaks stays one cell', async () => {
  const result = await run('v05d-legit-70-linebreaks.csv')
  assert.equal(result.table.unterminatedQuotes, 0)
  assert.ok(result.table.warnings.every((w) => !/quotation mark/.test(w)))
  assert.equal(result.table.rows.length, 2)
  assert.equal(result.table.headers.length, 3)
  const breaks = result.table.rows[0][2].split('\n').length - 1
  assert.ok(breaks >= 69 && breaks > MAX_QUOTED_LINE_BREAKS, `${breaks} line breaks in the first review`)
  assert.equal(result.reviews.length, 2)
  assert.ok(result.reviews.every((r) => r.rating !== null))
  assertExactSlices(result)
})

test('QA-34 a quote that swallows rows is still recovered, with typed columns or without', () => {
  const lines = ['id,rating,review', '1,5,"The light is soft and the magnets hold']
  for (let i = 2; i <= 200; i += 1) lines.push(`${i},${(i % 5) + 1},Review number ${i} says the kit is fast to set up`)
  const typed = parseCsv(lines.join('\n'))
  assert.equal(typed.unterminatedQuotes, 1)
  assert.equal(typed.rows.length, 201)
  assert.deepEqual(typed.rows[1], ['1', '5', 'The light is soft and the magnets hold'])
  assert.deepEqual(typed.rows[200], ['200', '1', 'Review number 200 says the kit is fast to set up'])

  const single = ['review', '"The light is soft and the magnets hold']
  for (let i = 2; i <= 200; i += 1) single.push(`Review number ${i} says the kit is fast to set up`)
  const one = parseCsv(single.join('\n'))
  assert.equal(one.unterminatedQuotes, 1)
  assert.equal(one.rows.length, 201)

  const old = parseCsv(read('tests/fixtures/qa/24-unterminated-quote.csv'))
  assert.ok(old.unterminatedQuotes >= 1)
  assert.equal(old.rows.length, 40, 'the round one file still reads as a header and 39 rows')
})

/* ───────────── QA-32 letters that happen to match a file signature ───────────── */

for (const [name, first] of [['v04j-first-cell-ID3.csv', 'ID3000'], ['v04k-first-cell-OTTO.csv', 'OTTO']]) {
  test(`QA-32 ${name}: a CSV whose first cell looks like a file signature is read`, async () => {
    assert.ok(!sniffBinary(fixture(name)), 'not taken for a binary file')
    const result = await run(name)
    assert.equal(result.table.headers.length, 3)
    assert.equal(result.table.rows[0][0], first)
    assert.equal(result.reviews.length, 8)
    assert.ok(result.reviews.every((r) => r.rating !== null))
    assert.ok(result.built.hooks.length >= 5)
  })
}

test('QA-32 signatures made only of letters need the control bytes of a real binary file', async () => {
  const body = 'rating,review\n5,I used to dread dark receptions with no ceiling.\n4,The magnets hold through a twelve hour wedding.\n'
  for (const signature of ['ID3', 'OTTO', 'GIF89a', 'GIF87a', 'RIFF', 'BZh', 'Rar!', 'wOFF', 'wOF2', '8BPS', '%PDF', 'II*', 'MM', 'BM', 'fLaC', 'OggS']) {
    const bytes = bytesOf(`${signature},${body}`)
    assert.ok(!sniffBinary(bytes), signature)
    const table = await tableFromFile({ name: 'export.csv', bytes })
    assert.equal(table.headers[0], signature)
    assert.equal(table.rows.length, 2)
  }
  // The same letters in front of real binary content are still refused.
  const noise = Array.from({ length: 64 }, (_, i) => (i * 7) % 32)
  for (const [signature, kind] of [['ID3', /audio/i], ['OTTO', /font/i], ['GIF89a', /image/i], ['RIFF', /./], ['%PDF-1.7\n', /PDF/], ['Rar!', /./], ['wOFF', /font/i]]) {
    const bytes = Uint8Array.from([...bytesOf(signature), ...noise, 0, 0, 1, 2, 3, 0, 255, 254])
    assert.ok(sniffBinary(bytes), `${signature} with binary content is recognised`)
    await assert.rejects(tableFromFile({ name: 'export.csv', bytes }), (e) => e instanceof IngestError && kind.test(e.message), signature)
  }
  await assert.rejects(tableFromFile({ name: '18e-pdf-renamed.csv', bytes: fixture('18e-pdf-renamed.csv') }), /This is a PDF/)
})

/* ───────────── QA-33 encodings that are not UTF-8 ───────────── */

for (const name of ['v03h-23-as-macroman.csv', 'v03b-macroman.csv']) {
  test(`QA-33 ${name}: a Mac Roman file is read as Mac Roman, and its quotes are the customer's words`, async () => {
    const decoded = decodeBytes(fixture(name))
    assert.equal(decoded.label, 'Mac Roman')
    assert.equal(decoded.assumed, true)
    assert.equal(decoded.certain, true)
    assert.ok(!looksGarbled(decoded.text), 'nothing in the text looks like a wrong decoding')
    const result = await run(name)
    assert.equal(result.table.encoding, 'Mac Roman')
    assert.equal(result.table.uncertainText, false)
    assert.ok(result.table.warnings.some((w) => /read as Mac Roman/.test(w)))
    assert.equal(result.damaged, 0)
    assert.ok(result.built.hooks.length >= 3)
    for (const words of shownWords(result.built)) assert.ok(!looksGarbled(words), words)
    assertExactSlices(result)
  })
}

test('QA-33 the Mac Roman file reads the same as its Windows 1252 twin', async () => {
  const mac = await run('v03h-23-as-macroman.csv')
  const windows = await run('23-cp1252.csv')
  assert.equal(windows.table.encoding, 'Windows 1252')
  assert.equal(windows.table.uncertainText, false)
  assert.deepEqual(mac.reviews.map((r) => r.text), windows.reviews.map((r) => r.text))
  assert.ok(mac.reviews[0].text.includes(`don${String.fromCodePoint(0x2019)}t dread`))
  assert.ok(mac.reviews[0].text.includes(`Caf${String.fromCodePoint(0xe9)}`))
  const accented = await run('v03b-macroman.csv')
  assert.ok(shownWords(accented.built).some((w) => /Señora López/.test(w)), 'accented names are quoted correctly')
})

for (const name of ['v03i-23-utf8-bad-byte.csv', 'v03c-utf8-one-bad-byte.csv']) {
  test(`QA-33 ${name}: one bad byte does not turn a UTF-8 file into Windows 1252`, async () => {
    const decoded = decodeBytes(fixture(name))
    assert.equal(decoded.label, 'UTF-8')
    assert.equal(decoded.replacements, 1)
    assert.ok(!/â€|Ã[ -¿]/.test(decoded.text), 'no double decoded characters')
    const result = await run(name)
    assert.ok(result.table.warnings.some((w) => /^1 character in this file could not be read/.test(w) && /not used as quotes/.test(w)))
    assert.equal(result.damaged, 1)
    assert.equal(result.mined.stats.damagedSentences, 1)
    const damagedReview = result.reviews.find((r) => r.damaged)
    assert.ok(damagedReview.text.includes(REPLACEMENT))
    for (const words of shownWords(result.built)) {
      assert.ok(!words.includes(REPLACEMENT), words)
      assert.ok(!looksGarbled(words), words)
    }
    // The rest of the file is intact and still quoted, special characters included.
    assert.ok(result.built.hooks.length >= 3)
    assertExactSlices(result)
  })
}

test('QA-33 looksGarbled tells wrong decodings from real typography', () => {
  const cp = String.fromCodePoint
  for (const text of [
    `I don${cp(0xd5)}t dread receptions anymore.`, // Mac Roman read as Windows 1252
    `I don${cp(0xed)}t dread receptions anymore.`,
    `Caf${cp(0xc8)} lighting is no problem`,
    `it${cp(0xe2)}${cp(0x20ac)}${cp(0x2122)}s fast`, // UTF-8 read as Windows 1252
    `Caf${cp(0xc3)}${cp(0xa9)} lighting`,
    `the best light ${REPLACEMENT} ever`,
    `said ${cp(0xd2)}that is the best light${cp(0xd3)} and left`,
  ]) assert.equal(looksGarbled(text), true, text)
  for (const text of [
    'plain ascii text, nothing to see',
    `I don${cp(0x2019)}t dread receptions. Caf${cp(0xe9)} lighting is no problem.`,
    `It${cp(0x2019)}s fast ${cp(0x2013)} really fast`,
    `Se${cp(0xf1)}ora L${cp(0xf3)}pez asked who did the lighting`,
    `Cost me ${cp(0x20ac)}89 and saved an evening`,
    `${cp(0x201c)}that is the best light${cp(0x201d)}`,
    `${cp(0xc9)}milie from Qu${cp(0xe9)}bec loves the na${cp(0xef)}ve look`,
    `Sch${cp(0xf6)}nes Licht, gro${cp(0xdf)}e Wirkung. ${cp(0xdc)}berall dabei.`,
  ]) assert.equal(looksGarbled(text), false, text)
})

test('QA-33 when the encoding cannot be told, sentences with special characters stay out of quotes, and the page says so', async () => {
  // Polish text saved as Windows 1250: neither Windows 1252 nor Mac Roman reads it right.
  const bytes = Uint8Array.from([
    ...bytesOf('id,rating,review\n1,5,'),
    0x8c, ...bytesOf('wietne '), 0x9c, ...bytesOf('wiat'), 0xb3, ...bytesOf('o do zdj'), 0xea, 0xe6,
    ...bytesOf(' na weselu. Magnesy trzymaj'), 0xb9, ...bytesOf(' mocno przez ca'), 0xb3, ...bytesOf('y dzie'), 0xf1, ...bytesOf('.\n'),
    ...bytesOf('2,5,The magnets hold through a twelve hour wedding and I never lost one.\n'),
    ...bytesOf('3,4,I used to dread dark receptions with no ceiling to bounce off.\n'),
  ])
  const decoded = decodeBytes(bytes)
  assert.equal(decoded.assumed, true)
  assert.equal(decoded.certain, false)
  const result = await run('opinie.csv', { bytes })
  assert.equal(result.table.uncertainText, true)
  const warning = result.table.warnings.find((w) => /could not be told for sure/.test(w))
  assert.ok(warning, 'the warning says the encoding is a guess')
  assert.match(warning, /kept out of quotes/)
  assert.match(warning, /CSV UTF-8/)
  assert.equal(result.reviews.length, 3)
  assert.equal(result.damaged, 1)
  assert.deepEqual(result.reviews.map((r) => Boolean(r.damaged)), [true, false, false])
  assert.equal(result.reviews[0].uncertain, true)
  assert.ok(result.built.hooks.length >= 1, 'plain sentences are still quoted')
  for (const words of shownWords(result.built)) assert.ok(!NON_ASCII.test(words), words)

  // A certain guess keeps the plain warning and keeps its quotes.
  const windows = await run('23-cp1252.csv')
  assert.ok(windows.table.warnings.some((w) => /^This file is not UTF-8, so it was read as Windows 1252/.test(w)))
  assert.equal(windows.damaged, 0)
  assert.ok(shownWords(windows.built).some((w) => NON_ASCII.test(w)) || windows.reviews.some((r) => NON_ASCII.test(r.text)))
})

test('QA-33 a review marked damaged is counted in the themes but never quoted', () => {
  const reviews = [
    { id: 0, row: 0, text: 'I used to dread dark receptions with no ceiling to bounce off, café lights and all.', rating: 5, product: '', damaged: true, uncertain: true },
    { id: 1, row: 1, text: 'I used to turn down indoor sessions all winter. Now the magnets hold and the light looks soft.', rating: 5, product: '' },
  ]
  const mined = mineReviews(reviews, taxonomy)
  const built = buildReviewHooks(mined, taxonomy)
  assert.equal(mined.stats.reviews, 2)
  assert.ok(built.hooks.length >= 1)
  assert.ok(built.hooks.every((h) => h.reviewId === 1))
  // Only the sentence that holds the uncertain characters is held back when the review is otherwise plain.
  const mixed = mineReviews([{ id: 0, row: 0, text: 'The café was dark. I used to dread dark receptions with no ceiling to bounce off.', rating: 5, product: '', damaged: true, uncertain: true }], taxonomy)
  const quotes = buildReviewHooks(mixed, taxonomy).hooks.map((h) => h.quote)
  assert.ok(quotes.every((q) => !NON_ASCII.test(q)))
})

/* ───────────── QA-04 files that are text but not a table ───────────── */

for (const [name, kind] of [
  ['v04d-logo.svg', /^This is an SVG image, not a spreadsheet\./],
  ['v04e-page.html', /^This is a web page, not a spreadsheet\./],
  ['v04m-data.xml', /^This is an XML file, not a spreadsheet\./],
  ['v04p-ndjson.csv', /^This is a JSON file, not a spreadsheet\./],
]) {
  test(`QA-04 ${name} is refused with a plain reason`, async () => {
    for (const as of [name, 'reviews.csv']) {
      await assert.rejects(tableFromFile({ name: as, bytes: fixture(name) }), (e) => e instanceof IngestError && kind.test(e.message) && /Export the reviews as CSV or XLSX/.test(e.message))
    }
  })
}

test('QA-04 a notes file loads with a warning, and a CSV that only holds markup in a cell is left alone', async () => {
  const notes = await tableFromFile({ name: 'v04i-notes.md', bytes: fixture('v04i-notes.md') })
  assert.equal(notes.headers.length, 1)
  assert.ok(notes.warnings.some((w) => /^This looks like a notes file, not a spreadsheet export\./.test(w) && /Check the preview/.test(w)))

  const csv = bytesOf('review,rating\n"<b>Love</b> it, the light is soft and the magnets hold all day",5\n"# one customer, 3 weddings",4\n"The <script>alert(1)</script> tag was in my review box",3\n')
  const table = await tableFromFile({ name: 'reviews.csv', bytes: csv })
  assert.deepEqual(table.headers, ['review', 'rating'])
  assert.equal(table.rows.length, 3)
  assert.ok(table.warnings.every((w) => !/notes file/.test(w)))
  const plain = await tableFromFile({ name: 'q01-fresh.csv', bytes: fixture('q01-fresh.csv') })
  assert.deepEqual(plain.warnings, [])
})

/* ───────────── QA-07 themes ───────────── */

test('QA-07 a theme is complaint led only with complaints from two reviews and more than half of its sentences', () => {
  const praise = ['This weighs less than my lunch.', 5]
  const complaint = ['Now it sags on my flash and the weight pulls the head down between frames.', 2]
  const weight = (result) => result.mined.themes.find((t) => t.label === 'Weight on the flash')

  const oneEach = fromRows([praise, complaint])
  assert.ok(weight(oneEach), 'both sentences sit under the weight theme')
  assert.equal(weight(oneEach).complaintLed, false, 'one complaint out of two is not most')
  assert.ok(oneEach.built.hooks.some((h) => h.quote === praise[0]), 'the praise is still offered as a hook')

  const oneComplaintAlone = fromRows([complaint])
  assert.equal(weight(oneComplaintAlone).complaintLed, false, 'a single review cannot lead a theme')

  const tie = fromRows([praise, ['It feels light on the flash and the weight never bothers my wrist.', 5], complaint, ['Too heavy for my small flash, the head droops under the weight.', 2]])
  assert.equal(weight(tie).complaintLed, false, 'half is not more than half')

  const most = fromRows([praise, complaint, ['Too heavy for my small flash, the head droops under the weight.', 2], ['The weight makes my flash sag forward at every wedding.', 1]])
  assert.equal(weight(most).complaints, 3)
  assert.equal(weight(most).complaintLed, true)

  for (const result of [oneEach, tie, most]) {
    for (const theme of result.mined.themes) {
      if (theme.complaintLed) assert.ok(theme.complaints * 2 > theme.mentions && theme.complaints >= 2, theme.label)
    }
  }
})

test('QA-07 q01-fresh: few themes are complaint led, and praise is not lost with them', async () => {
  const result = await run('q01-fresh.csv')
  const led = result.mined.themes.filter((t) => t.complaintLed)
  assert.ok(led.length <= 3, `${led.length} of ${result.mined.themes.length} themes are complaint led`)
  for (const theme of led) assert.ok(theme.complaints >= 2 && theme.complaints * 2 > theme.mentions, theme.label)
  for (const label of ['Weight on the flash', 'Price and value', 'Creative control']) {
    const theme = themeByLabel(result.mined, label)
    if (theme) assert.equal(theme.complaintLed, false, label)
  }
  const quotes = result.built.hooks.map((h) => h.quote)
  assert.ok(quotes.includes('This weighs less than my lunch.'))
  assert.ok(quotes.includes('This year the lobby portraits paid for the whole kit in one weekend.'))
})

test('QA-07 q01-fresh: sentences sit under themes they are about', async () => {
  const result = await run('q01-fresh.csv')
  const holds = (label, start) => (themeByLabel(result.mined, label)?.quotes || []).some((q) => q.text.startsWith(start))
  const candidate = (start) => result.mined.candidates.find((c) => c.text.startsWith(start))
  const themesOf = (start) => (candidate(start)?.themeIds || []).map((id) => result.mined.themes.find((t) => t.id === id)?.label ?? id)

  assert.ok(!holds('Creative control', 'Arrived with a tear near the rim'), 'the rim of a dome is not a rim light')
  assert.ok(!themesOf('Arrived with a tear near the rim').includes('Creative control'))
  assert.ok(!holds('Straps, velcro and tape', 'I do wish the carrying case had a strap'), 'a strap on a carrying case is not a strap on the flash')
  assert.ok(!themesOf('I do wish the carrying case had a strap').includes('Straps, velcro and tape'))
  assert.ok(!holds('Speed on set', 'Great product, fast shipping'), 'fast shipping is not speed on set')

  const steam = candidate('The steam lit up and the background fell to black')
  assert.ok(steam, 'the sentence is a candidate')
  assert.equal(steam.complaint, false)
  assert.equal(steam.pain, false, 'a background that fell to black is praise')
  assert.notEqual(steam.polarity, 'negative')
  for (const theme of result.mined.themes) {
    assert.ok(!(theme.painQuotes || []).some((q) => q.text.startsWith('The steam lit up')), theme.label)
  }
})

test('QA-07 the word lists carry their exclusions', () => {
  const concept = (key) => CONCEPTS.find((c) => c.key === key)
  assert.ok(concept('speed').not.some((phrase) => /shipping/.test(phrase)))
  assert.ok(concept('attachments').not.some((phrase) => /case/.test(phrase)))
  assert.ok(!concept('creative').words.includes('rim'), 'the bare word "rim" no longer files a sentence under creative control')
  // The same words still count where they belong.
  const speed = fromRows([['Fast to set up, I am shooting in under a minute at every reception.', 5], ['Setup is fast and I never miss the first dance now.', 5]])
  assert.ok(themeByLabel(speed.mined, 'Speed on set'))
  const rim = fromRows([['I stack a blue gel and a grid for a moody rim light at receptions.', 5], ['The grid gives me a tight rim light on the groom.', 5]])
  assert.ok(themeByLabel(rim.mined, 'Creative control'))
})

/* ───────────── QA-36 reviews that do not use the sample's vocabulary ───────────── */

const LIFTED = [
  'The best thing I can say: guests stopped squinting.',
  'My second shooter borrowed it at a barn wedding and I did not get it back until dessert.',
  'Watched one video in the car, popped the dome on, and the pictures made my sister cry.',
  'Sets up quicker than my coffee order.',
  'The HR lady asked if I retouched them on the spot.',
  'This weighs less than my lunch.',
  'Senior portraits behind the bleachers at dusk used to end when the sun did.',
  'Bare flash gave me demon eyes and a shiny nose, the dome gives me fur you want to touch.',
]

test('QA-36 q01-fresh: the lines a copywriter would lift are offered', async () => {
  const result = await run('q01-fresh.csv')
  const { hooks } = result.built
  assert.ok(hooks.length >= 12, `built ${hooks.length} hooks from 24 reviews in everyday words`)
  assert.ok(hooks.length <= 24)
  const quotes = hooks.map((h) => h.quote)
  for (const line of LIFTED) assert.ok(quotes.includes(line), `missing: ${line}`)
  // The two old way stories the first build graded high but never showed.
  assert.ok(quotes.some((q) => q.startsWith("My daughter's quinceanera was in a dim banquet hall")))
  assert.ok(quotes.some((q) => q.startsWith('I dreaded dance recital season')))
  assert.equal(new Set(quotes).size, quotes.length, 'a quote sits under one hook')
  assertExactSlices(result)
})

test('QA-36 the bar did not move: every hook shown grades seven or more, and filler stays out', async () => {
  assert.equal(REVIEW_HOOK_BAR, 7)
  for (const name of ['q01-fresh.csv', 'v08d-title-rows.csv', 'v02l-statement-prompt-two-columns.csv', 'v03b-macroman.csv']) {
    const result = await run(name)
    for (const hook of result.built.hooks) {
      if (hook.kind === 'themeLine') continue
      assert.ok(hook.quality >= REVIEW_HOOK_BAR, `${hook.quality}: ${hook.text}`)
      const cut = standaloneSpan(hook.quote, { contextNamesThing: true })
      assert.ok(cut, `no standalone span: ${hook.quote}`)
    }
  }
  for (const line of LIFTED) assert.ok(grade(line) >= REVIEW_HOOK_BAR, `${grade(line)}: ${line}`)
  for (const weak of [
    'Great product, fast shipping, would recommend.',
    'Swapping from the sphere to the grid takes about a second.',
    'It fits every flash I have ever owned and it is basically indestructible.',
    'Works as described and arrived on time, would buy again.',
    'Good quality product and the price is fair for what you get.',
    'I am very happy with this purchase and I would recommend it.',
    'School picture day, 300 kids, a gym with orange sodium lamps.',
  ]) assert.ok(grade(weak) < REVIEW_HOOK_BAR, `${grade(weak)}: ${weak}`)
  const q01 = await run('q01-fresh.csv')
  assert.ok(!q01.built.hooks.some((h) => /fast shipping/.test(h.quote)))
  assert.ok(q01.built.belowBar > 0, 'the lines left out are still counted')
})

test('QA-36 the new signals do not lean on product words', () => {
  const signals = (text) => quoteQuality(text, { whole: true }).signals
  assert.equal(signals('The HR lady asked if I retouched them on the spot.').reaction, true)
  assert.equal(signals('The HR lady asked if I retouched them on the spot.').people, true)
  assert.equal(signals('Sets up quicker than my coffee order.').vivid, true)
  assert.equal(signals('This weighs less than my lunch.').vivid, true)
  assert.equal(signals('This year the lobby portraits paid for the whole kit in one weekend.').payoff, true)
  assert.equal(signals('Last Friday we kept going forty minutes past sunset.').number, true)
  // A number with no unit beside it is not a number fact, and a comparison of time is not a picture.
  assert.equal(signals('I gel two rim lights and shoot portraits all afternoon.').number, false)
  assert.equal(signals('My terrier will not sit still for more than a blink.').vivid, false)
  assert.equal(signals('Fits my two different speedlights, which saved me buying two sets.').feature, true)
  assert.equal(signals('Great product, fast shipping, would recommend.').fragment, true)
})

test('QA-36 small files of everyday reviews give hooks, and thin files still give few', async () => {
  const six = await run('v03b-macroman.csv')
  assert.equal(six.reviews.length, 6)
  assert.ok(six.built.hooks.length >= 2, 'a six review file is not left empty')
  const one = await run('26-one-row.csv')
  assert.ok(one.built.hooks.length <= 2)
  const three = await run('26b-three-rows.csv')
  assert.ok(three.built.hooks.length <= 6)
})

/* ───────────── QA-37 complaint mode ───────────── */

test('QA-37 "Sound familiar?" sits only in front of a struggle, never in front of praise', () => {
  const sample = mineTable(parseCsvTable(read('public/samples/sample-reviews.csv')), { includeComplaints: true })
  const toddler = sample.built.hooks.find((h) => /toddler loses interest/.test(h.quote))
  assert.ok(toddler, 'the five star toddler line is shown')
  assert.equal(toddler.rating, 5)
  assert.equal(toddler.shape, 'quote')
  assert.ok(!/Sound familiar/.test(toddler.text))
  assert.equal(toddler.text, `"${toddler.quote}"`)

  const framed = sample.built.hooks.filter((h) => /^Sound familiar\?/.test(h.text))
  assert.ok(framed.length >= 1)
  for (const hook of framed) {
    const sentence = sample.mined.candidates.find((c) => c.reviewId === hook.reviewId && c.text.includes(hook.quote))
    assert.ok(sentence, hook.quote)
    assert.ok(sentence.oldWay || sentence.complaint, `praise framed as a struggle: ${hook.quote}`)
  }

  for (const includeComplaints of [false, true]) {
    const praise = fromRows(
      [
        ['The MagBox opens like an umbrella and I am shooting before the toddler loses interest.', 5],
        ['Sets up quicker than my coffee order, no problem at all.', 5],
        ['Nobody notices the flash anymore, they just notice they look good.', 5],
      ],
      { includeComplaints },
    )
    assert.ok(praise.built.hooks.length >= 2)
    for (const hook of praise.built.hooks) assert.ok(!/Sound familiar/.test(hook.text), hook.text)
  }
})

test('QA-37 words that only sound negative do not make a five star line a complaint', () => {
  const result = fromRows([
    ['The MagBox opens like an umbrella and I am shooting before the toddler loses interest.', 5],
    ['Cafe lighting is no problem now, and I fell in love with flash again.', 5],
  ])
  for (const candidate of result.mined.candidates) {
    assert.equal(candidate.complaint, false, candidate.text)
    assert.notEqual(candidate.polarity, 'negative', candidate.text)
  }
  // A real fear of the product is still a complaint side story, not an old way story.
  const fear = fromRows([['I was afraid I would rip it pulling it over the flash.', 5], ['I was scared of flash for years before this kit.', 5]])
  const rip = fear.mined.candidates.find((c) => /rip it/.test(c.text))
  if (rip) assert.equal(rip.oldWay, false)
})

/* ───────────── QA-01 the one line graded six ───────────── */

test('QA-01 a feature statement is not a hook', () => {
  const line = 'Fits my two different speedlights, which saved me buying two sets.'
  assert.ok(grade(line) < REVIEW_HOOK_BAR, `graded ${grade(line)}`)
  const sample = mineTable(parseCsvTable(read('public/samples/sample-reviews.csv')))
  assert.ok(sample.reviews.some((r) => r.text.includes(line)), 'the line is in the sample')
  assert.ok(!sample.built.hooks.some((h) => h.quote === line || h.text.includes('two different speedlights')))
  assert.ok(sample.built.hooks.length >= 12 && sample.built.hooks.length <= 24)
  assert.ok(sample.built.customerWords > sample.built.themeLines)
  for (const hook of sample.built.hooks) if (hook.kind !== 'themeLine') assert.ok(hook.quality >= REVIEW_HOOK_BAR, hook.text)
  // Saving something real still counts as a payoff.
  assert.ok(grade('Cost me 89 dollars and saved a whole evening of editing.') >= REVIEW_HOOK_BAR)
})
