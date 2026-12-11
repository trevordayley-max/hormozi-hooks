import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCsvTable } from '../src/lib/csv.js'
import {
  detectColumns,
  profileColumns,
  parseRating,
  extractReviews,
  splitSentences,
  scoreSentence,
  buildThemeDefinitions,
  mineReviews,
  mineReviewsAsync,
  buildReviewHooks,
  quotedSpans,
  bestSpan,
  quotesForSharpening,
} from '../src/lib/reviews.js'
import { tableFromFile, IngestError } from '../src/lib/ingest.js'
import { DIMENSIONS, indexTaxonomy } from '../src/lib/taxonomy.js'
import { findDuplicatePairs, hookKey } from '../src/lib/dedupe.js'
import { hasDash } from '../src/lib/text.js'
import { read, readBytes, realTaxonomy, fixtureTaxonomy } from './helpers.mjs'

const sampleTable = () => parseCsvTable(read('public/samples/sample-reviews.csv'))
const bytesOf = (text) => new TextEncoder().encode(text)

function minedSample(taxonomy = realTaxonomy()) {
  const table = sampleTable()
  const mapping = detectColumns(table.headers, table.rows)
  const { reviews } = extractReviews(table, mapping)
  return { table, mapping, reviews, mined: mineReviews(reviews, taxonomy), taxonomy }
}

/* ───────────── column detection ───────────── */

test('sample file: finds the review, rating and product columns', () => {
  const table = sampleTable()
  assert.deepEqual(table.headers, ['Review ID', 'Date', 'Product', 'Rating', 'Title', 'Review', 'Verified', 'Helpful Votes'])
  const detected = detectColumns(table.headers, table.rows)
  assert.equal(table.headers[detected.text], 'Review')
  assert.equal(table.headers[detected.rating], 'Rating')
  assert.equal(table.headers[detected.product], 'Product')
  assert.equal(detected.error, '')
})

test('odd header fixture: detection works from the cell contents, not the header name', () => {
  const table = parseCsvTable(read('tests/fixtures/odd-header-reviews.csv'))
  assert.equal(table.delimiter, ';')
  const detected = detectColumns(table.headers, table.rows)
  assert.equal(table.headers[detected.text], 'What did you think?')
  assert.equal(table.headers[detected.rating], 'Stars')
  assert.equal(table.headers[detected.product], 'Which item?')
})

test('a long title column does not beat the review body', () => {
  const rows = []
  for (let i = 0; i < 30; i++) rows.push([`Great modifier number ${i} for weddings`, `I have used this at ${i + 2} receptions now and the light is soft, quick to set up, and it has never fallen off my flash.`])
  const detected = detectColumns(['Review Title', 'Body'], rows)
  assert.equal(detected.text, 1)
})

test('header hints help when reviews are very short', () => {
  const rows = [['1', 'Love it'], ['2', 'Great'], ['3', 'Too pricey'], ['4', 'Works well']]
  const detected = detectColumns(['id', 'comment'], rows)
  assert.equal(detected.text, 1)
})

test('a file with no free text column is rejected with a clear message', () => {
  const rows = [['SKU-1', '19.99', '4', '2025-01-01'], ['SKU-2', '24.50', '12', '2025-01-02'], ['SKU-3', '9.00', '7', '2025-01-03']]
  const detected = detectColumns(['sku', 'price', 'qty', 'date'], rows)
  assert.equal(detected.text, -1)
  assert.match(detected.error, /No column in this file looks like review text/)
  assert.equal(detectColumns([], []).text, -1)
})

test('a numeric vote or id column is not mistaken for the rating', () => {
  const rows = []
  for (let i = 0; i < 20; i++) rows.push([String(i + 1), String((i % 5) + 1), String(i % 4), 'This grid is quick to swap and the beam is tight and clean every time.'])
  const detected = detectColumns(['Row', 'Stars', 'Helpful Votes', 'Feedback'], rows)
  assert.equal(detected.rating, 1)
  assert.equal(detected.text, 3)
})

test('profileColumns reports useful statistics', () => {
  const table = sampleTable()
  const columns = profileColumns(table.headers, table.rows)
  const review = columns.find((c) => c.header === 'Review')
  const id = columns.find((c) => c.header === 'Review ID')
  assert.ok(review.stats.avgWords > 15)
  assert.ok(review.stats.sentenceShare > 0.8)
  assert.ok(review.textEligible)
  assert.ok(!id.textEligible)
  assert.ok(review.examples.length > 0)
})

test('parseRating understands common rating formats', () => {
  assert.equal(parseRating('5'), 5)
  assert.equal(parseRating('4.5'), 4.5)
  assert.equal(parseRating('4,5'), 4.5)
  assert.equal(parseRating('5 stars'), 5)
  assert.equal(parseRating('4/5'), 4)
  assert.equal(parseRating('8/10'), 4)
  assert.equal(parseRating('3 out of 5'), 3)
  assert.equal(parseRating('★★★★'), 4)
  assert.equal(parseRating(''), null)
  assert.equal(parseRating('great'), null)
  assert.equal(parseRating('2025'), null)
})

test('extractReviews skips blank and repeated reviews and scales 10 point ratings', () => {
  const table = { headers: ['r', 't'], rows: [['10', 'Soft light and quick to swap.'], ['2', ''], ['8', 'soft light and quick to swap'], ['6', 'Too heavy on my small flash.']] }
  const { reviews, empty, repeated } = extractReviews(table, { text: 1, rating: 0, product: -1 })
  assert.equal(reviews.length, 2)
  assert.equal(empty, 1)
  assert.equal(repeated, 1)
  assert.deepEqual(reviews.map((r) => r.rating), [5, 3])
  const sample = minedSample()
  assert.equal(sample.reviews.length, 80, '82 rows minus two blank review cells')
})

/* ───────────── ingestion of messy files ───────────── */

test('tableFromFile reads CSV bytes with a BOM', async () => {
  const table = await tableFromFile({ name: 'sample-reviews.csv', bytes: readBytes('public/samples/sample-reviews.csv') })
  assert.equal(table.kind, 'csv')
  assert.equal(table.headers[0], 'Review ID')
  assert.equal(table.rows.length, 82)
})

test('tableFromFile reads the XLSX sample and matches the CSV sample', async () => {
  const { default: readWorkbook } = await import('read-excel-file/node')
  const reader = (buffer) => readWorkbook(Buffer.from(buffer))
  const xlsx = await tableFromFile({ name: 'sample-reviews.xlsx', bytes: readBytes('public/samples/sample-reviews.xlsx'), xlsxReader: reader })
  const csv = sampleTable()
  assert.equal(xlsx.kind, 'xlsx')
  assert.equal(xlsx.sheet, 'Reviews')
  assert.equal(xlsx.sheetCount, 2)
  assert.deepEqual(xlsx.headers, csv.headers)
  assert.equal(xlsx.rows.length, csv.rows.length)
  const reviewCol = csv.headers.indexOf('Review')
  assert.deepEqual(xlsx.rows.map((r) => r[reviewCol]), csv.rows.map((r) => r[reviewCol].replace(/\r\n/g, '\n')))
  const detected = detectColumns(xlsx.headers, xlsx.rows)
  assert.equal(xlsx.headers[detected.text], 'Review')
  assert.equal(xlsx.headers[detected.rating], 'Rating')
})

test('tableFromFile reads the odd header XLSX fixture and detection still works', async () => {
  const { default: readWorkbook } = await import('read-excel-file/node')
  const table = await tableFromFile({
    name: 'odd-header-reviews.xlsx',
    bytes: readBytes('tests/fixtures/odd-header-reviews.xlsx'),
    xlsxReader: (buffer) => readWorkbook(Buffer.from(buffer)),
  })
  const detected = detectColumns(table.headers, table.rows)
  assert.equal(table.headers[detected.text], 'What did you think?')
})

test('tableFromFile picks the sheet that holds the reviews', async () => {
  const reader = async () => [
    { sheet: 'Summary', data: [['Metric', 'Value'], ['Average', 4.6], ['Count', 3]] },
    { sheet: 'Raw', data: [['When', 'Words'], [new Date('2025-01-02T00:00:00Z'), 'I love how fast this snaps onto my flash at receptions.'], [null, 'It fell off once when I bumped a doorway, which was annoying.'], [null, null]] },
  ]
  const table = await tableFromFile({ name: 'book.xlsx', bytes: new Uint8Array([0x50, 0x4b, 3, 4]), xlsxReader: reader })
  assert.equal(table.sheet, 'Raw')
  assert.deepEqual(table.headers, ['When', 'Words'])
  assert.equal(table.rows[0][0], '2025-01-02')
  assert.equal(table.rows.length, 2, 'the fully blank row is dropped')
})

test('tableFromFile rejects files it cannot use, with readable messages', async () => {
  await assert.rejects(tableFromFile({ name: 'empty.csv', bytes: new Uint8Array() }), (e) => e instanceof IngestError && /empty/.test(e.message))
  await assert.rejects(tableFromFile({ name: 'only-header.csv', bytes: bytesOf('Review,Rating\n') }), /header row but no data/)
  await assert.rejects(tableFromFile({ name: 'old.xls', bytes: new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2]) }), /\.xls workbooks are not supported/)
  await assert.rejects(tableFromFile({ name: 'photo.png', bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0]) }), /does not look like a CSV or XLSX/)
  await assert.rejects(tableFromFile({ name: 'fake.xlsx', bytes: bytesOf('a,b\n1,2\n') }), /not an Excel workbook/)
  await assert.rejects(
    tableFromFile({ name: 'broken.xlsx', bytes: new Uint8Array([0x50, 0x4b, 3, 4, 9, 9]), xlsxReader: async () => { throw new Error('bad zip') } }),
    /could not be read as an Excel workbook/,
  )
})

test('tableFromFile handles tab delimited and UTF-16 exports', async () => {
  const tsv = await tableFromFile({ name: 'export.tsv', bytes: bytesOf('id\tcomment\n1\tSoft, even light at every reception I shoot.\n') })
  assert.equal(tsv.delimiter, '\t')
  assert.equal(tsv.rows[0][1], 'Soft, even light at every reception I shoot.')
  const text = 'id,comment\n1,Quick to swap between the grid and the sphere.\n'
  const utf16 = new Uint8Array(2 + text.length * 2)
  utf16[0] = 0xff
  utf16[1] = 0xfe
  for (let i = 0; i < text.length; i++) utf16[2 + i * 2] = text.charCodeAt(i)
  const table = await tableFromFile({ name: 'utf16.csv', bytes: utf16 })
  assert.deepEqual(table.headers, ['id', 'comment'])
})

/* ───────────── sentences and scoring ───────────── */

test('splitSentences returns exact slices of the input', () => {
  const text = '  I love it. It cost $2.50 vs. the other one!!  Really?\nNew line here \u{1F525}  '
  const parts = splitSentences(text)
  assert.deepEqual(parts.map((p) => p.text), ['I love it.', 'It cost $2.50 vs. the other one!!', 'Really?', 'New line here \u{1F525}'])
  for (const p of parts) assert.equal(text.slice(p.start, p.end), p.text)
  assert.deepEqual(splitSentences(''), [])
  assert.deepEqual(splitSentences('No punctuation at all').map((p) => p.text), ['No punctuation at all'])
})

test('scoreSentence rewards quotable lines and penalises fragments and links', () => {
  const strong = scoreSentence('I used to dread receptions, but the MagSphere saved my first dance photos in 5 seconds.')
  const weak = scoreSentence('Good.')
  const link = scoreSentence('See my full gallery at https://example.com/gallery for more photos of this.')
  assert.ok(strong.score > 6, `strong line scored ${strong.score}`)
  assert.ok(weak.score < 0)
  assert.ok(link.score < strong.score - 3)
  assert.equal(strong.features.firstPerson, true)
  assert.equal(strong.features.product, true)
  assert.equal(strong.features.change, true)
})

test('scoreSentence reads polarity, including negation and rating fallback', () => {
  assert.equal(scoreSentence('I love how soft the light is.').polarity, 'positive')
  assert.equal(scoreSentence('It is overpriced and the magnet came loose.').polarity, 'negative')
  assert.equal(scoreSentence('No more fumbling with velcro at receptions.').polarity, 'positive')
  assert.equal(scoreSentence('No more fumbling with velcro at receptions.').pain, true, 'it still names a pain')
  assert.equal(scoreSentence('It arrived on a Tuesday.', { rating: 1 }).polarity, 'negative')
  assert.equal(scoreSentence('It arrived on a Tuesday.', { rating: 5 }).polarity, 'positive')
  assert.equal(scoreSentence('It arrived on a Tuesday.').polarity, 'neutral')
})

/* ───────────── themes ───────────── */

test('theme definitions link to whatever taxonomy is supplied', () => {
  const defs = buildThemeDefinitions(fixtureTaxonomy())
  const speed = defs.find((d) => d.id === 'concept:speed')
  const durability = defs.find((d) => d.id === 'concept:durability')
  const value = defs.find((d) => d.id === 'concept:value')
  assert.equal(speed.angle, 'a-speed')
  assert.equal(durability.angle, 'a-durability')
  assert.equal(value.angle, 'a-value')
  assert.equal(value.painPoint, 'pp-price')
  assert.equal(defs.find((d) => d.id === 'concept:setup').painPoint, 'pp-setup')
  assert.equal(defs.find((d) => d.id === 'concept:lightQuality').painPoint, 'pp-harsh')
})

test('theme definitions survive an empty taxonomy and an unknown one', () => {
  const empty = buildThemeDefinitions({ personas: [], angles: [], formats: [], tones: [], painPoints: [] })
  assert.ok(empty.length > 10)
  assert.ok(empty.every((d) => d.angle === '' && d.painPoint === ''))
  const custom = buildThemeDefinitions({ personas: [], angles: [{ id: 'underwater-housing', label: 'Underwater Housing' }], formats: [], tones: [], painPoints: [] })
  const own = custom.find((d) => d.id === 'taxonomy:angle:underwater-housing')
  assert.ok(own, 'an angle no concept covers gets its own theme')
  assert.deepEqual(own.words, ['underwater', 'housing'])
})

test('real taxonomy: every linked id exists', () => {
  const taxonomy = realTaxonomy()
  const index = indexTaxonomy(taxonomy)
  for (const def of buildThemeDefinitions(taxonomy)) {
    if (def.angle) assert.ok(index.angles.has(def.angle), `${def.id} angle ${def.angle}`)
    if (def.painPoint) assert.ok(index.painPoints.has(def.painPoint), `${def.id} pain point ${def.painPoint}`)
  }
})

test('mining the sample finds themes, pain points, phrases and quotes', () => {
  const { mined, reviews } = minedSample()
  assert.equal(mined.stats.reviews, 80)
  assert.equal(mined.stats.withRating, 80)
  assert.ok(mined.stats.avgRating > 3.5 && mined.stats.avgRating < 4.6)
  assert.ok(mined.stats.negative >= 8, 'the sample includes one to three star complaints')
  assert.ok(mined.looksLikeReviews)
  assert.ok(mined.themes.length >= 8, `found ${mined.themes.length} themes`)
  const labels = mined.themes.map((t) => t.label)
  for (const expected of ['Price and value', 'Magnets and fit', 'Speed on set', 'Gels and color']) assert.ok(labels.includes(expected), `missing theme ${expected}`)
  for (const theme of mined.themes) {
    assert.ok(theme.reviewCount >= 1)
    assert.ok(theme.quotes.length >= 1)
    for (const quote of theme.quotes) {
      const review = reviews.find((r) => r.id === quote.reviewId)
      assert.ok(review.text.includes(quote.text), 'theme quotes are verbatim slices of the review')
    }
  }
  assert.ok(mined.painPoints.length >= 3)
  assert.ok(mined.painPoints.some((p) => /price|value/i.test(p.label)))
  assert.ok(mined.phrases.some((p) => p.phrase.includes('game changer')))
  assert.ok(mined.phrases.every((p) => p.count >= 1))
  assert.ok(mined.quotes.length >= 8)
  assert.ok(mined.quotes[0].score >= mined.quotes[mined.quotes.length - 1].score)
})

test('themes are sorted by how many reviews mention them', () => {
  const { mined } = minedSample()
  const core = mined.themes.filter((t) => !t.catchAll)
  for (let i = 1; i < core.length; i++) assert.ok(core[i - 1].reviewCount >= core[i].reviewCount)
})

test('frequent terms outside every lexicon land in a catch all theme', () => {
  const reviews = []
  for (let i = 0; i < 12; i++) reviews.push({ id: i, text: `The zipper pouch arrived dented on delivery number ${i}.`, rating: 3, product: '' })
  for (let i = 12; i < 20; i++) reviews.push({ id: i, text: `I love how quick it is to swap at receptions, visit ${i}.`, rating: 5, product: '' })
  const mined = mineReviews(reviews, fixtureTaxonomy())
  const catchAll = mined.themes.filter((t) => t.catchAll)
  assert.ok(catchAll.length >= 1)
  assert.ok(catchAll.some((t) => /zipper|pouch|dented|delivery/.test(t.label)), catchAll.map((t) => t.label).join(' | '))
  assert.ok(catchAll[0].quotes.length > 0)
})

test('non review text is flagged', () => {
  const rows = []
  for (let i = 0; i < 30; i++) rows.push({ id: i, text: `Model ${i} ships with a silicone band and a carrying pouch included in the box.`, rating: null, product: '' })
  assert.equal(mineReviews(rows, fixtureTaxonomy()).looksLikeReviews, false)
  assert.equal(mineReviews([], fixtureTaxonomy()).looksLikeReviews, false)
})

test('mineReviewsAsync matches the sync result and reports progress on 6,000 reviews', async () => {
  const base = minedSample().reviews
  const many = []
  for (let i = 0; i < 6000; i++) many.push({ ...base[i % base.length], id: i, text: `${base[i % base.length].text} (${i})` })
  const taxonomy = realTaxonomy()
  const progress = []
  const started = Date.now()
  const mined = await mineReviewsAsync(many, taxonomy, { onProgress: (p) => progress.push(p) })
  const elapsed = Date.now() - started
  assert.equal(mined.stats.reviews, 6000)
  assert.ok(progress.length >= 10, 'progress is reported while mining')
  assert.equal(progress[progress.length - 1], 1)
  assert.ok(elapsed < 15000, `6,000 reviews took ${elapsed} ms`)
  const sync = mineReviews(many.slice(0, 500), taxonomy)
  const asyncSmall = await mineReviewsAsync(many.slice(0, 500), taxonomy, { chunkSize: 50 })
  assert.deepEqual(asyncSmall.themes.map((t) => [t.id, t.reviewCount]), sync.themes.map((t) => [t.id, t.reviewCount]))
})

/* ───────────── hook building ───────────── */

test('quotedSpans finds straight and curly quotes', () => {
  assert.deepEqual(quotedSpans('Why photographers say "game changer" about “the sphere”'), ['game changer', 'the sphere'])
  assert.deepEqual(quotedSpans('No quotes here'), [])
})

test('bestSpan is always an exact slice and never crosses quote marks or dashes', () => {
  const long = 'I used to dread receptions with low ceilings, but now I just snap on the MagSphere and the light looks soft and natural every single time'
  const span = bestSpan(long)
  assert.ok(span.length > 0)
  assert.ok(long.includes(span))
  assert.ok(span.split(/\s+/).length <= 14)
  assert.equal(span, 'I used to dread receptions with low ceilings', 'cut at the clause boundary, keeping the stronger half')
  assert.equal(bestSpan('My old softbox took ten minutes and a lot of swearing.'), 'My old softbox took ten minutes and a lot of swearing.')
  // Changed in the fix round (QA-01): five words is too thin to carry a hook, so it is no longer returned.
  assert.equal(bestSpan('Short and sweet line here.'), '')
  assert.equal(bestSpan('He said "wow" and left.'), '')
  assert.equal(bestSpan('Soft light — quick swap'), '')
  assert.equal(bestSpan(''), '')
})

function assertHooksAreHonest(hooks, reviews) {
  for (const h of hooks) {
    assert.equal(h.source, 'review')
    assert.ok(h.text.trim().length > 0)
    // Changed in the fix round (QA-01): a strong quote that fits no theme is still a hook, so the
    // theme may be blank. The quote is always there.
    assert.ok(h.quote, 'every review hook carries the review it came from')
    assert.equal(typeof h.theme, 'string')
    assert.ok(['customerWords', 'themeLine'].includes(h.kind))
    if (h.kind === 'customerWords') assert.ok(quotedSpans(h.text).length === 1, 'customer words are in quotation marks')
    else assert.equal(quotedSpans(h.text).length, 0, 'a written line never wears quotation marks')
    const review = reviews.find((r) => r.id === h.reviewId)
    assert.ok(review, 'hook points at a real review')
    assert.ok(review.text.includes(h.quote), `original quote is verbatim: ${h.quote}`)
    for (const span of quotedSpans(h.text)) {
      assert.ok(review.text.includes(span), `quoted words are a verbatim span of the review: "${span}"`)
      assert.ok(h.quote.includes(span), 'and of the quote shown under the hook')
    }
    assert.ok(!hasDash(h.text), 'no em or en dashes')
  }
}

test('review hooks: quoted text is a verbatim span of the source review', () => {
  const { mined, reviews, taxonomy } = minedSample()
  const { hooks } = buildReviewHooks(mined, taxonomy)
  assert.ok(hooks.length >= 15, `built ${hooks.length} hooks`)
  assertHooksAreHonest(hooks, reviews)
  assert.ok(hooks.some((h) => quotedSpans(h.text).length > 0), 'some hooks use the customer\'s own words')
})

test('review hooks cover several formats and only use real taxonomy ids', () => {
  const { mined, taxonomy } = minedSample()
  const { hooks } = buildReviewHooks(mined, taxonomy)
  // Changed in the fix round (QA-01): hooks are now customer words or written lines, and the
  // "shape" says how the line is built. The old kinds (testimonial, beforeAfter and so on) are gone.
  const kinds = new Set(hooks.map((h) => h.kind))
  for (const kind of ['customerWords', 'themeLine']) assert.ok(kinds.has(kind), `missing ${kind}`)
  const shapes = new Set(hooks.map((h) => h.shape))
  for (const shape of ['quote', 'soundFamiliar']) assert.ok(shapes.has(shape), `missing ${shape}`)
  assert.ok(shapes.has('question') || shapes.has('claim') || shapes.has('pain'))
  const index = indexTaxonomy(taxonomy)
  for (const h of hooks) {
    for (const dim of DIMENSIONS) {
      const values = Array.isArray(h[dim.hookField]) ? h[dim.hookField] : [h[dim.hookField]]
      for (const v of values) if (v) assert.ok(index[dim.key].has(v), `${dim.key} id ${v} exists`)
    }
    if (h.kind === 'customerWords') assert.equal(h.needsProof, true, 'customer claims need the real review behind them')
  }
  assert.ok(new Set(hooks.map((h) => h.format).filter(Boolean)).size >= 3)
  assert.ok(new Set(hooks.map((h) => h.themeId)).size >= 6)
  assert.ok(hooks.some((h) => h.personas.length > 0))
})

test('review hooks are deduped against each other and against an existing list', () => {
  const { mined, taxonomy } = minedSample()
  const first = buildReviewHooks(mined, taxonomy)
  assert.equal(findDuplicatePairs(first.hooks).length, 0)
  const against = first.hooks.slice(0, 5).map((h) => ({ text: h.text.toUpperCase() }))
  const second = buildReviewHooks(mined, taxonomy, { against })
  assert.ok(second.duplicatesRemoved >= first.duplicatesRemoved + 5)
  const keys = new Set(second.hooks.map((h) => hookKey(h.text)))
  for (const a of against) assert.ok(!keys.has(hookKey(a.text)), 'a hook already in the list is not repeated')
  assert.equal(findDuplicatePairs(second.hooks).length, 0)
  assert.ok(buildReviewHooks(mined, taxonomy, { max: 7 }).hooks.length <= 7)
})

test('review hooks work with a taxonomy that shares no ids with the real one', () => {
  const taxonomy = fixtureTaxonomy()
  const table = sampleTable()
  const { reviews } = extractReviews(table, detectColumns(table.headers, table.rows))
  const mined = mineReviews(reviews, taxonomy)
  const { hooks } = buildReviewHooks(mined, taxonomy)
  assert.ok(hooks.length >= 10)
  assertHooksAreHonest(hooks, reviews)
  assert.ok(hooks.some((h) => h.format === 'f-testimonial'))
  assert.ok(hooks.some((h) => h.format === 'f-pain'))
})

test('odd header fixture runs end to end', () => {
  const table = parseCsvTable(read('tests/fixtures/odd-header-reviews.csv'))
  const mapping = detectColumns(table.headers, table.rows)
  const { reviews, empty } = extractReviews(table, mapping)
  assert.equal(reviews.length, 11)
  assert.equal(empty, 1)
  const taxonomy = realTaxonomy()
  const mined = mineReviews(reviews, taxonomy)
  const { hooks } = buildReviewHooks(mined, taxonomy)
  assert.ok(mined.themes.length >= 3)
  assert.ok(hooks.length >= 5)
  assertHooksAreHonest(hooks, reviews)
})

test('reviews with nothing usable produce no hooks instead of crashing', () => {
  const taxonomy = realTaxonomy()
  const mined = mineReviews([{ id: 0, text: 'ok', rating: null, product: '' }, { id: 1, text: '\u{1F44D}', rating: null, product: '' }], taxonomy)
  assert.deepEqual(buildReviewHooks(mined, taxonomy).hooks, [])
  assert.deepEqual(buildReviewHooks(mineReviews([], taxonomy), taxonomy).hooks, [])
})

test('quotesForSharpening numbers the top quotes per theme', () => {
  const { mined } = minedSample()
  const quotes = quotesForSharpening(mined, { themes: 5, perTheme: 2 })
  assert.ok(quotes.length >= 5 && quotes.length <= 10)
  quotes.forEach((q, i) => {
    assert.equal(q.index, i)
    assert.ok(q.text && q.theme.label)
  })
})

test('complaints about the product are kept out of the hooks unless asked for', () => {
  const taxonomy = realTaxonomy()
  const rows = [
    ['It keeps falling off my flash and I lost it at a wedding. Disappointed.', 1],
    ['Fell off twice during the reception, the fit is loose and it slips.', 2],
    ['The grip is loose on my flash and it slips when I tilt the head.', 2],
    ['I used to dread dark receptions with my old dome. Now the light is soft and I love it.', 5],
    ['Soft, flattering light every time. I love how fast it snaps on at a wedding.', 5],
    ['The light is so soft that my clients think I use a softbox. Amazing at receptions.', 5],
  ]
  const reviews = rows.map(([text, rating], i) => ({ id: i + 1, row: i + 1, text, rating, product: '' }))
  const mined = mineReviews(reviews, taxonomy)
  const complaintThemes = mined.themes.filter((t) => t.complaintLed)
  assert.ok(complaintThemes.length >= 1, 'a theme made of one and two star reviews is complaint led')
  const quiet = buildReviewHooks(mined, taxonomy)
  const complaintIds = new Set(complaintThemes.map((t) => t.id))
  assert.ok(quiet.hooks.length > 0)
  assert.ok(quiet.hooks.every((h) => !complaintIds.has(h.themeId)), 'no hook is built on a complaint led theme')
  assert.ok(quiet.hooks.every((h) => (reviews.find((r) => r.id === h.reviewId).rating ?? 5) >= 4), 'no hook quotes an unhappy review')
  assert.equal(quiet.skippedThemes, complaintThemes.length)
  assert.ok(quiet.hooks.some((h) => h.text.includes('"I used to dread dark receptions with my old dome."')), 'old way pain from a happy review becomes a hook')

  const loud = buildReviewHooks(mined, taxonomy, { includeComplaints: true })
  assert.equal(loud.skippedThemes, 0)
  assert.ok(loud.hooks.some((h) => complaintIds.has(h.themeId)), 'with the option on, complaints are used as pains')
  for (const h of loud.hooks) for (const span of quotedSpans(h.text)) assert.ok(h.quote.includes(span))
})

test('pain without ratings still becomes hooks when it describes the old way', () => {
  const taxonomy = realTaxonomy()
  const texts = [
    'I used to hate taping gels to my old flash. This is so much easier and I love it.',
    'Before this I dreaded setting up a softbox alone. Now setup is fast and easy.',
    'My old softbox was a nightmare to set up. This one is fast and I love it.',
  ]
  const mined = mineReviews(texts.map((text, i) => ({ id: i + 1, row: i + 1, text, rating: null, product: '' })), taxonomy)
  const { hooks } = buildReviewHooks(mined, taxonomy)
  assert.ok(hooks.some((h) => /^Sound familiar\? "/.test(h.text)), 'a struggle is quoted back as a pain hook')
})
