// Fix round tests for the review miner: hook quality (QA-01), bounded work (QA-06),
// clustering (QA-07) and Pros / Cons columns (QA-29).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCsvTable } from '../src/lib/csv.js'
import {
  detectColumns,
  extractReviews,
  splitSentences,
  buildThemeDefinitions,
  mineReviews,
  mineReviewsAsync,
  buildReviewHooks,
  quotedSpans,
  standaloneSpan,
  quoteQuality,
  reviewHookKind,
  quotesForSharpening,
  REVIEW_HOOK_BAR,
  MAX_REVIEW_CHARS,
} from '../src/lib/reviews.js'
import { CONCEPTS } from '../src/lib/reviewLexicon.js'
import { assertsNeverClaim } from '../src/lib/claims.js'
import { sourceLabel } from '../src/lib/exportHooks.js'
import { hasDash } from '../src/lib/text.js'
import { read, realTaxonomy, fixtureTaxonomy } from './helpers.mjs'

const taxonomy = realTaxonomy()
const wordsIn = (text) => text.trim().split(/\s+/).filter(Boolean).length

function fromCsv(path) {
  const table = parseCsvTable(read(path))
  const mapping = detectColumns(table.headers, table.rows)
  const extracted = extractReviews(table, mapping)
  const mined = mineReviews(extracted.reviews, taxonomy)
  return { table, mapping, ...extracted, mined, built: buildReviewHooks(mined, taxonomy) }
}

function fromRows(rows, options) {
  const reviews = rows.map(([text, rating], i) => ({ id: i + 1, row: i + 1, text, rating: rating ?? null, product: '' }))
  const mined = mineReviews(reviews, taxonomy)
  return { reviews, mined, built: buildReviewHooks(mined, taxonomy, options) }
}

const sample = fromCsv('public/samples/sample-reviews.csv')
const ALL_LINES = CONCEPTS.flatMap((c) => (c.lines || []).map((line) => ({ ...line, concept: c.key })))

/* ───────────── QA-01 fewer, better hooks ───────────── */

test('QA-01 the sample gives a short list, never more hooks than distinct quotes', () => {
  const { hooks, customerWords, themeLines, belowBar } = sample.built
  assert.ok(hooks.length >= 12 && hooks.length <= 24, `built ${hooks.length} hooks`)
  assert.equal(customerWords + themeLines, hooks.length)
  assert.ok(customerWords > themeLines, 'customer words lead')
  assert.ok(belowBar > hooks.length, 'most sentences do not make the bar, and that is counted')
  const quotes = new Set(hooks.map((h) => `${h.reviewId}:${h.quote}`))
  assert.equal(quotes.size, hooks.length, 'a quote sits under exactly one hook')
})

for (const [file, reviewCount] of [['tests/fixtures/qa/26-one-row.csv', 1], ['tests/fixtures/qa/26b-three-rows.csv', 3]]) {
  test(`QA-01 ${file}: a tiny file gives a handful of hooks, not a page of them`, () => {
    const { reviews, built } = fromCsv(file)
    assert.equal(reviews.length, reviewCount)
    assert.ok(built.hooks.length >= 1)
    assert.ok(built.hooks.length <= reviewCount * 2, `${built.hooks.length} hooks from ${reviewCount} reviews`)
    const sentences = reviews.flatMap((r) => splitSentences(r.text).map((s) => s.text))
    for (const hook of built.hooks) assert.ok(sentences.includes(hook.quote), 'the quote under a hook is one whole sentence of one review')
    assert.equal(new Set(built.hooks.map((h) => h.quote)).size, built.hooks.length)
  })
}

test('QA-01 limits: two hooks per review, three per theme, two "Sound familiar?"', () => {
  const { hooks } = sample.built
  const count = (key) => {
    const map = new Map()
    for (const h of hooks) if (key(h)) map.set(key(h), (map.get(key(h)) || 0) + 1)
    return Math.max(0, ...map.values())
  }
  assert.ok(count((h) => h.reviewId) <= 2)
  assert.ok(count((h) => (h.kind === 'customerWords' ? h.themeId : '')) <= 3)
  assert.ok(hooks.filter((h) => /^Sound familiar\?/.test(h.text)).length <= 2)
  for (const shape of ['pain', 'question', 'claim']) assert.ok(hooks.filter((h) => h.kind === 'themeLine' && h.shape === shape).length <= 2, `at most two ${shape} lines`)
  assert.ok(hooks.filter((h) => h.kind === 'themeLine').length <= 4)
  assert.ok(hooks.every((h) => !/^(?:Before:|Why photographers say)/.test(h.text)), 'the template shapes that were cut stay cut')
})

/* ───────────── QA-01 the bar ───────────── */

test('QA-01 quoteQuality: scenes and turns score high, stock praise and flat statements score low', () => {
  assert.equal(REVIEW_HOOK_BAR, 7)
  const grade = (text) => quoteQuality(text).score
  for (const strong of ['I used to dread receptions with black ceilings.', 'My umbrella once blew into a lake.', 'My old softbox took ten minutes and a lot of swearing.', 'It is like carrying a small window in my bag.']) {
    assert.ok(grade(strong) >= 8, `${grade(strong)} for: ${strong}`)
  }
  for (const weak of [
    'I gel two rim lights in team colors for senior athlete portraits.',
    // Nobody speaking, nothing pictured, no product named: a caption, not a customer.
    'Listing photos with warm lamps and blue window light used to look terrible.',
    'Swapping from the sphere to the grid takes about a second.',
    'I love it so much and would highly recommend it to anyone.',
    'Honestly the best purchase I have made for my flash this year.',
    'This product is a total game changer for my wedding work.',
    'The quality is great and the shipping was fast and easy.',
  ]) {
    assert.ok(grade(weak) < REVIEW_HOOK_BAR, `${grade(weak)} for: ${weak}`)
  }
  const { signals } = quoteQuality('I used to dread receptions with black ceilings.')
  assert.equal(signals.contrast, true)
  assert.equal(signals.feeling, true)
  assert.equal(quoteQuality('This product is a total game changer for my wedding work.').signals.cliche, true)
  assert.equal(quoteQuality('I gel two rim lights in team colors for senior athlete portraits.').signals.tension, false)
})

test('QA-01 nothing under the bar is shown, on the sample and on small files', () => {
  for (const run of [sample, fromCsv('tests/fixtures/qa/26b-three-rows.csv'), fromCsv('tests/fixtures/odd-header-reviews.csv')]) {
    for (const hook of run.built.hooks.filter((h) => h.kind === 'customerWords')) {
      assert.ok(hook.quality >= REVIEW_HOOK_BAR, `${hook.quality}: ${hook.text}`)
      const [span] = quotedSpans(hook.text)
      const whole = hook.quote.replace(/[.!?]+$/, '') === span.replace(/[.!?]+$/, '')
      assert.ok(quoteQuality(span.replace(/\.$/, ''), { whole }).score >= REVIEW_HOOK_BAR - 0.5, 'the grade can be recomputed from the words on the card')
    }
  }
  const raised = buildReviewHooks(sample.mined, taxonomy, { bar: 9 })
  assert.ok(raised.hooks.length < sample.built.hooks.length)
  assert.ok(raised.hooks.filter((h) => h.kind === 'customerWords').every((h) => h.quality >= 9))
  assert.ok(raised.belowBar > sample.built.belowBar)
})

test('QA-01 stock praise alone produces no hooks', () => {
  const { built } = fromRows([
    ['Love it. Highly recommend. Game changer.', 5],
    ['Great product, works great, would buy again.', 5],
    ['Best purchase ever, I love it so much and highly recommend it.', 5],
    ['Awesome quality and fast shipping. Five stars.', 5],
  ])
  assert.deepEqual(built.hooks, [])
})

/* ───────────── QA-01 whole thoughts ───────────── */

test('QA-01 standaloneSpan keeps whole thoughts and rejects fragments', () => {
  const none = (text, options) => assert.equal(standaloneSpan(text, options), null, text)
  none('They fell apart in a season.')
  none('It works every single time I need it to.')
  none('That one is my favorite of the whole bunch.')
  none('And then the whole thing fell off my flash during the toast.')
  none('Which is exactly what I needed for dark receptions.')
  none('The new one is noticeably lighter and my flash head no longer droops when I tilt it up.')
  none('The grid is my favorite because')
  none('Three things I noticed after six weddings:')
  none('Soft light.')
  none('He said "wow" and walked off with my flash.')
  none('Soft light — quick swap at every single reception.')
  // Too long and no clean place to cut: skipped, not chopped.
  none('I have been shooting weddings for about eleven years now and this little rubber dome thing has honestly outlasted three different camera bodies')

  const whole = standaloneSpan('My old softbox took ten minutes and a lot of swearing.')
  assert.deepEqual(whole, { span: 'My old softbox took ten minutes and a lot of swearing.', whole: true, implied: false })

  // "It" may lean on the product only when the review has just named it, and the span says so.
  none('It is like carrying a small window in my bag.', { contextNamesThing: false })
  assert.deepEqual(standaloneSpan('It is like carrying a small window in my bag.', { contextNamesThing: true }), { span: 'It is like carrying a small window in my bag.', whole: true, implied: true })
  // A pronoun opener is fine when the thing is named inside the span.
  assert.equal(standaloneSpan('This softbox opens like an umbrella in about two seconds.').implied, false)

  const long = 'I used to dread receptions with low ceilings, but now I just snap on the MagSphere and the light looks soft and natural every single time'
  const cut = standaloneSpan(long)
  assert.equal(cut.span, 'I used to dread receptions with low ceilings')
  assert.equal(cut.whole, false)
})

test('QA-01 every span is an exact slice of six to eighteen words, on every sentence of the sample', () => {
  let found = 0
  for (const review of sample.reviews) {
    for (const sentence of splitSentences(review.text)) {
      const result = standaloneSpan(sentence.text, { contextNamesThing: true })
      if (!result) continue
      found += 1
      assert.ok(sentence.text.includes(result.span), result.span)
      assert.ok(wordsIn(result.span) >= 6 && wordsIn(result.span) <= 18, result.span)
      assert.ok(!/^(?:and|but|so|because|which|or|also)\b/i.test(result.span), `starts mid thought: ${result.span}`)
    }
  }
  assert.ok(found > 60)
})

test('QA-01 the exact slice rule: words in quotation marks are a slice of the review shown under them', () => {
  for (const run of [sample, fromCsv('tests/fixtures/qa/26-one-row.csv'), fromCsv('tests/fixtures/qa/26b-three-rows.csv'), fromCsv('tests/fixtures/qa/23-cp1252.csv')]) {
    for (const hook of run.built.hooks) {
      const review = run.reviews.find((r) => r.id === hook.reviewId)
      assert.ok(review.text.includes(hook.quote))
      for (const span of quotedSpans(hook.text)) {
        assert.ok(hook.quote.includes(span), `"${span}" is not a slice of: ${hook.quote}`)
        assert.ok(review.text.includes(span))
      }
      assert.ok(!hasDash(hook.text))
      assert.ok(!hook.text.includes('!'))
    }
  }
  // A span cut out of the middle of a sentence gets no full stop that the customer did not type.
  const { built } = fromRows([['I used to dread receptions with low ceilings, but now I just snap on the MagSphere and the light looks soft and natural every single time.', 5]])
  assert.equal(built.hooks.length, 1)
  assert.equal(built.hooks[0].text, '"I used to dread receptions with low ceilings"')
})

test('QA-01 "Sound familiar?" only goes on a struggle told in the first person, with no happy ending inside it', () => {
  for (const run of [sample, fromCsv('tests/fixtures/qa/26b-three-rows.csv'), fromCsv('tests/fixtures/odd-header-reviews.csv'), fromCsv('tests/fixtures/qa/10b-no-header.csv')]) {
    for (const hook of run.built.hooks.filter((h) => h.shape === 'soundFamiliar')) {
      const [span] = quotedSpans(hook.text)
      assert.match(span, /\b(?:I|my|me|we|our)\b/i, span)
      assert.doesNotMatch(span, /\b(?:now|finally|no longer|anymore)\b/i, span)
      assert.ok(hook.quote.replace(/[.!?]+$/, '') === span.replace(/[.!?]+$/, ''), 'the whole sentence, not a cut')
    }
  }
  assert.ok(sample.built.hooks.some((h) => h.shape === 'soundFamiliar'))
  const praise = fromRows([['The MagBox opens like an umbrella and I am shooting before the toddler loses interest.', 5], ['I love how my softbox opens in two seconds at every single newborn session.', 5]])
  assert.ok(praise.built.hooks.every((h) => h.shape !== 'soundFamiliar'), 'never on praise')
})

test('QA-01 a pronoun that leans on the product is never used on a struggle', () => {
  const { built } = fromRows([['I bought the knockoffs first. They fell apart in a season. This kit has lasted three years of weddings.', 5]])
  assert.ok(built.hooks.every((h) => !h.text.includes('They fell apart')), 'an ad reader would take "they" for the product')
})

/* ───────────── QA-01 grounding of written lines ───────────── */

function lineFor(hook) {
  return ALL_LINES.find((line) => line.text === hook.text)
}

function quoteBacksLine(line, quote) {
  const text = ` ${quote.toLowerCase().replace(/[^a-z0-9']+/g, ' ')} `
  return line.all.every((group) => group.some((term) => (term.endsWith('*') ? text.includes(` ${term.slice(0, -1)}`) : text.includes(` ${term} `) || text.includes(` ${term}s `))))
}

test('QA-01 a written line is only shown above a review that backs that exact line', () => {
  const runs = [sample, fromCsv('tests/fixtures/qa/26b-three-rows.csv'), fromCsv('tests/fixtures/qa/23-cp1252.csv'), fromCsv('tests/fixtures/qa/32b-survey-header-statement.csv')]
  let lines = 0
  for (const run of runs) {
    for (const hook of run.built.hooks.filter((h) => h.kind === 'themeLine')) {
      lines += 1
      const line = lineFor(hook)
      assert.ok(line, `a written line comes from the lexicon: ${hook.text}`)
      assert.ok(quoteBacksLine(line, hook.quote), `"${hook.quote}" does not back "${hook.text}"`)
      assert.equal(quotedSpans(hook.text).length, 0)
      assert.equal(hook.shape, line.kind)
    }
  }
  assert.ok(lines >= 4)
})

test('QA-01 the pocket line needs a pocket, and a pain line needs a struggle', () => {
  const pocketLine = ALL_LINES.find((l) => /pocket/.test(l.text)).text
  const withPocket = fromRows([['The whole kit squashed into a side pocket. I use it at every wedding now.', 5]])
  assert.ok(withPocket.built.hooks.some((h) => h.text === pocketLine && /pocket/.test(h.quote)))
  const noPocket = fromRows([['The whole kit fits in my bag, which I love since my old kit needed its own suitcase.', 5]])
  assert.ok(noPocket.built.hooks.every((h) => h.text !== pocketLine))

  const seesaw = ALL_LINES.find((l) => /seesaw/.test(l.text))
  assert.equal(seesaw.needs, 'struggle')
  const praise = fromRows([
    ['With the MagGrid on, my flash head stays level and nothing droops all night.', 5],
    ['Nothing sags and the flash head never tips forward, even with two grids on.', 5],
    ['My flash head does not droop at all with the sphere on, which surprised me.', 5],
    ['The flash head holds steady with no drooping through a ten hour wedding day.', 5],
    ['Light on the flash head, so nothing tips or sags when I tilt up to bounce.', 5],
  ])
  assert.ok(praise.built.hooks.every((h) => h.text !== seesaw.text), 'praise does not back a pain line')
  const rows = [
    ['My old softbox was so heavy that my flash head drooped all night. The MagBox does not do that.', 5],
    ['Before this, my old dome was so heavy the flash head would sag halfway through the reception. Not any more.', 5],
    ['My old bounce card was heavy enough to tip the flash head forward every time I looked away. This one stays put.', 5],
  ]
  // With the default bar the struggles are quoted word for word, and a quote sits under one hook only.
  const quoted = fromRows(rows)
  assert.ok(quoted.built.hooks.length >= 2 && quoted.built.hooks.every((h) => h.kind === 'customerWords'))
  // Raise the bar so nothing is quoted: the line may now stand above one of the struggles.
  const struggle = fromRows(rows, { bar: 10 })
  const shown = struggle.built.hooks.find((h) => h.text === seesaw.text)
  assert.ok(shown, struggle.built.hooks.map((h) => h.text).join(' | '))
  assert.ok(/heavy/.test(shown.quote) && /head/.test(shown.quote))
  assert.ok(struggle.built.hooks.filter((h) => h.quote === shown.quote).length === 1, 'the backing review is not also quoted on another card')
})

test('QA-01 every written line in the lexicon is short, clean and backed by word groups', () => {
  assert.ok(ALL_LINES.length >= 12)
  for (const line of ALL_LINES) {
    assert.ok(['pain', 'question', 'claim'].includes(line.kind), line.text)
    assert.ok(['struggle', 'praise', 'any'].includes(line.needs), line.text)
    assert.ok(Array.isArray(line.all) && line.all.length >= 1 && line.all.every((g) => Array.isArray(g) && g.length >= 1), `no evidence groups: ${line.text}`)
    assert.ok(wordsIn(line.text) <= 14, `too long: ${line.text}`)
    assert.ok(!hasDash(line.text) && !line.text.includes('!') && !/["“”]/.test(line.text), line.text)
    assert.equal(assertsNeverClaim(line.text), false, line.text)
    if (line.kind === 'question') assert.ok(line.text.endsWith('?'))
    else assert.ok(/[.?]$/.test(line.text), `ends with punctuation: ${line.text}`)
  }
  const texts = ALL_LINES.map((l) => l.text).join('\n')
  assert.ok(!/One system\. Every look|Stack as you go|^Before:|Why photographers say/m.test(texts), 'the generic lines are gone')
  assert.equal(new Set(ALL_LINES.map((l) => l.text)).size, ALL_LINES.length)
  for (const concept of CONCEPTS) assert.equal(concept.templates, undefined, 'fill in the blank templates are gone')
})

/* ───────────── QA-01 never claim guard ───────────── */

test('QA-01 a quote that asserts a never claim is not used as a headline', () => {
  const { built, mined } = fromRows([
    ['This dome is indestructible, I have thrown it across rooms at three weddings.', 5],
    ['One system now fits every flash I own, and it all stacks.', 5],
    ['Totally safe for newborns, I point it straight at the baby from two feet.', 5],
    ['My old softbox took ten minutes and a lot of swearing.', 5],
  ])
  assert.ok(built.neverClaimSkipped >= 2, `skipped ${built.neverClaimSkipped}`)
  for (const hook of built.hooks) {
    assert.equal(assertsNeverClaim(hook.text), false, hook.text)
    assert.ok(!/indestructible|fits every flash|safe for newborns/i.test(hook.text))
  }
  assert.ok(built.hooks.some((h) => h.text === '"My old softbox took ten minutes and a lot of swearing."'))
  for (const q of quotesForSharpening(mined)) assert.equal(assertsNeverClaim(q.text), false, 'not sent for sharpening either')
  assert.ok(sample.built.neverClaimSkipped >= 1, 'the sample holds one such review')
  assert.ok(sample.built.hooks.every((h) => !assertsNeverClaim(h.text)))
})

/* ───────────── QA-01 honest labels ───────────── */

test('QA-01 reviewHookKind tells customer words from a written line, from the card alone', () => {
  const { hooks } = sample.built
  for (const hook of hooks) {
    assert.equal(reviewHookKind(hook), hook.kind)
    // Favorites keep only a few fields; the label must survive that.
    assert.equal(reviewHookKind({ text: hook.text, source: 'review', quote: hook.quote }), hook.kind)
  }
  assert.ok(hooks.some((h) => h.kind === 'themeLine') && hooks.some((h) => h.kind === 'customerWords'))
  assert.equal(reviewHookKind({ text: 'A line written by hand.', source: 'library' }), '')
  assert.equal(reviewHookKind({ text: 'Flash, minus the fear.', source: 'review', quote: 'I was scared of flash for years.' }), 'themeLine')
  assert.equal(reviewHookKind({ text: '"I was scared of flash for years."', source: 'review', quote: 'I was scared of flash for years.' }), 'customerWords')
  // Quotation marks around words the review does not contain are not customer words.
  assert.equal(reviewHookKind({ text: '"Flash finally makes sense."', source: 'review', quote: 'I was scared of flash for years.' }), 'themeLine')
  // Broken stored data never throws and never invents a label.
  assert.equal(reviewHookKind({ text: 'A saved hook', source: 'review', quote: { a: 1 } }), 'customerWords')
  assert.equal(reviewHookKind({ text: 42, source: 'review', quote: 'I was scared of flash for years.' }), 'themeLine')
  assert.equal(reviewHookKind(null), '')
  // The CSV export uses the same rule for its source column.
  assert.equal(sourceLabel({ text: 'Flash, minus the fear.', source: 'review', quote: 'I was scared of flash for years.' }), 'Written from reviews')
  assert.equal(sourceLabel({ text: '"I was scared of flash for years."', source: 'review', quote: 'I was scared of flash for years.' }), 'Review sourced')
  assert.equal(sourceLabel({ text: 'Flash, minus the fear.', source: 'review', ai: true, quote: 'I was scared of flash for years.' }), 'Written from reviews (AI)')
})

test('QA-01 works with a taxonomy that shares no ids with the real one', () => {
  const other = fixtureTaxonomy()
  const mined = mineReviews(sample.reviews, other)
  const { hooks } = buildReviewHooks(mined, other)
  assert.ok(hooks.length >= 12 && hooks.length <= 24)
  assert.equal(new Set(hooks.map((h) => `${h.reviewId}:${h.quote}`)).size, hooks.length)
})

/* ───────────── QA-06 bounded work ───────────── */

test('QA-06 a huge cell is capped at a sentence or word boundary and reported', () => {
  const sentence = 'I used to dread dark receptions with no ceiling to bounce off. '
  const table = { headers: ['review'], rows: [[sentence.repeat(3000)], ['love '.repeat(40000)], ['Short and normal review about soft light.']] }
  const started = Date.now()
  const { reviews, truncated } = extractReviews(table, { text: 0, rating: -1, product: -1 })
  assert.equal(truncated, 2)
  assert.equal(reviews.length, 3)
  assert.ok(reviews[0].text.length <= MAX_REVIEW_CHARS && reviews[0].text.length > MAX_REVIEW_CHARS - 200)
  assert.ok(reviews[0].text.endsWith('bounce off.'), 'cut at the end of a sentence')
  assert.ok(reviews[1].text.length <= MAX_REVIEW_CHARS)
  assert.ok(/love$/.test(reviews[1].text), 'never cut inside a word')
  assert.equal(reviews[2].text, 'Short and normal review about soft light.')
  const mined = mineReviews(reviews, taxonomy)
  buildReviewHooks(mined, taxonomy)
  assert.ok(Date.now() - started < 3000, `took ${Date.now() - started} ms`)
})

test('QA-06 mining time grows with the text, not with its square', () => {
  const make = (n) => [{ id: 1, row: 1, text: 'I love love love how it works really really well and '.repeat(n).slice(0, MAX_REVIEW_CHARS), rating: 5, product: '' }]
  const time = (reviews) => {
    const started = process.hrtime.bigint()
    for (let i = 0; i < 5; i++) mineReviews(reviews, taxonomy)
    return Number(process.hrtime.bigint() - started) / 5e6
  }
  time(make(20))
  const full = time(make(200))
  assert.ok(full < 400, `one capped cell took ${full.toFixed(1)} ms`)
  // 500 capped cells, 3 million characters, the worst a 25 MB file of long cells can do per chunk.
  const many = Array.from({ length: 60 }, (_, i) => ({ ...make(200)[0], id: i, text: `${make(200)[0].text} ${i}` }))
  const started = Date.now()
  mineReviews(many, taxonomy)
  assert.ok(Date.now() - started < 6000, `60 capped cells took ${Date.now() - started} ms`)
})

test('QA-06 mineReviewsAsync hands control back by characters, not only by review count', async () => {
  const text = 'I used to dread dark receptions with no ceiling to bounce off. '.repeat(90)
  const few = Array.from({ length: 50 }, (_, i) => ({ id: i, row: i, text: `Review ${i}. ${text}`, rating: 5, product: '' }))
  let pauses = 0
  const mined = await mineReviewsAsync(few, taxonomy, { pause: async () => { pauses += 1 } })
  assert.equal(mined.stats.reviews, 50)
  assert.ok(pauses >= 2, `50 long reviews are fewer than one chunk of 400, yet it paused ${pauses} times`)
  let small = 0
  await mineReviewsAsync(few, taxonomy, { chunkChars: 10_000, pause: async () => { small += 1 } })
  assert.ok(small >= 20)
})

/* ───────────── QA-07 clustering ───────────── */

test('QA-07 "dropped" on its own is not a durability word', () => {
  const { mined } = fromRows([
    ['Editing time dropped by half since I started using gels at receptions.', 5],
    ['I dropped two gels under a banquet table and never found them.', 3],
    ['Last year I shot forty weddings with it and the flimsy sheets are gone.', 5],
    ['My prices dropped nothing, but my stress did.', 5],
  ])
  assert.equal(mined.themes.find((t) => t.label === 'Durability'), undefined, mined.themes.map((t) => t.label).join(' | '))
  const real = fromRows([['I have dropped it, sat on it and crushed it in my bag for two seasons.', 5], ['My old plastic dome cracked in a month.', 5]])
  assert.ok(real.mined.themes.some((t) => t.label === 'Durability'))
})

test('QA-07 Durability in the sample leads with its praise and is not written off as complaints', () => {
  const durability = sample.mined.themes.find((t) => t.label === 'Durability')
  assert.ok(durability)
  assert.equal(durability.complaintLed, false)
  assert.match(durability.quotes[0].text, /^I have dropped it, sat on it and crushed it/)
  assert.ok(durability.quotes.every((q) => !/editing time|banquet table|last year/i.test(q.text)))
  // A theme whose sentences mostly grumble is still marked.
  const led = sample.mined.themes.filter((t) => t.complaintLed).map((t) => t.label)
  assert.ok(led.includes('Price and value'), led.join(' | '))
  assert.ok(!led.includes('Setup and teardown') && !led.includes('Speed on set'))
})

test('QA-07 no junk catch all themes: numbers, wishes and stop words never name a theme', () => {
  const junk = /\b(?:three|two|wish|hour|hours|corporate|about|really|every|would)\b/i
  for (const theme of sample.mined.themes.filter((t) => t.catchAll)) assert.ok(!junk.test(theme.term), theme.label)
  assert.ok(sample.mined.themes.filter((t) => t.catchAll).length <= 3)
  const rows = []
  for (let i = 0; i < 12; i++) rows.push([`I wish for three more hours at corporate events, visit ${i}.`, 4])
  for (let i = 0; i < 12; i++) rows.push([`The zipper pouch arrived dented on delivery number ${i}.`, 3])
  const { mined } = fromRows(rows)
  const terms = mined.themes.filter((t) => t.catchAll).map((t) => t.term)
  assert.ok(terms.some((t) => /zipper|pouch|dent|deliver/.test(t)), terms.join(' | '))
  assert.ok(terms.every((t) => !/wish|three|hour/.test(t)), terms.join(' | '))
})

test('QA-07 a pain quote is listed under one theme only', () => {
  const seen = new Map()
  for (const pain of sample.mined.painPoints) {
    for (const quote of pain.quotes) {
      const key = `${quote.reviewId}:${quote.text}`
      assert.ok(!seen.has(key), `"${quote.text}" is under ${seen.get(key)} and ${pain.label}`)
      seen.set(key, pain.label)
    }
  }
  assert.ok(seen.size >= 10)
  const confidence = sample.mined.painPoints.find((p) => p.label === 'Confidence with flash')
  assert.ok(!confidence || confidence.quotes.every((q) => !/nervous I would tear/.test(q.text)), 'a fit worry is not a fear of flash')
})

test('QA-07 Quality of light is not tied to the Before / After angle', () => {
  const defs = buildThemeDefinitions(taxonomy)
  const light = defs.find((d) => d.label === 'Quality of light')
  const beforeAfter = taxonomy.angles.find((a) => /before/i.test(a.label))
  assert.ok(light && beforeAfter)
  assert.notEqual(light.angle, beforeAfter.id)
  const angle = taxonomy.angles.find((a) => a.id === light.angle)
  assert.ok(!angle || /light|soft/i.test(`${angle.label} ${angle.id}`), 'blank unless the taxonomy has an angle about light')
  assert.ok(sample.built.hooks.filter((h) => h.theme === 'Quality of light').every((h) => h.angle !== beforeAfter.id))
})

/* ───────────── QA-29 Pros and Cons ───────────── */

test('QA-29 Pros and Cons columns are both read, and the Cons side is never praise', () => {
  const table = parseCsvTable(read('tests/fixtures/qa/09c-pros-cons.csv'))
  const mapping = detectColumns(table.headers, table.rows)
  const pros = table.headers.indexOf('Pros')
  const cons = table.headers.indexOf('Cons')
  assert.deepEqual([mapping.text, ...mapping.extraText].sort(), [pros, cons])
  assert.equal(mapping.consColumn, cons)
  const { reviews } = extractReviews(table, mapping)
  assert.equal(reviews.length, table.rows.length)
  assert.ok(reviews[0].text.includes('The magnets are strong') && reviews[0].text.includes('It is expensive'))
  assert.ok(reviews[0].consFrom > 0)
  const mined = mineReviews(reviews, taxonomy)
  const consSentences = mined.themes.flatMap((t) => t.quotes).filter((q) => /expensive/.test(q.text))
  assert.ok(consSentences.length > 0)
  assert.ok(consSentences.every((q) => q.complaint && q.polarity === 'negative'))
  const { hooks } = buildReviewHooks(mined, taxonomy)
  assert.ok(hooks.every((h) => !/expensive|easy to lose/.test(h.text + h.quote)), 'the Cons box is never turned into a hook')

  // One free text column: nothing extra is read.
  const single = detectColumns(sample.table.headers, sample.table.rows)
  assert.deepEqual(single.extraText, [])
  assert.equal(single.consColumn, -1)
})

test('QA-07 from a theme that is mostly complaints, only an old way story in a happy review is quoted', () => {
  const led = new Set(sample.mined.themes.filter((t) => t.complaintLed).map((t) => t.id))
  assert.ok(led.size >= 2)
  assert.equal(sample.built.skippedThemes, led.size)
  const fromLed = sample.built.hooks.filter((h) => led.has(h.themeId))
  for (const hook of fromLed) {
    assert.equal(hook.kind, 'customerWords', 'no line is written for a complaint led theme')
    assert.ok(hook.rating >= 4, `quoted from a happy review: ${hook.text}`)
    const sentence = sample.mined.candidates.find((s) => s.text === hook.quote && s.reviewId === hook.reviewId)
    assert.equal(sentence.oldWay, true, `about the old way, not about this product: ${hook.quote}`)
    assert.equal(sentence.complaint, false)
  }
  assert.ok(sample.built.hooks.every((h) => (sample.reviews.find((r) => r.id === h.reviewId).rating ?? 5) >= 4), 'no hook quotes an unhappy review')
  assert.ok(sample.built.hooks.some((h) => h.text.includes('I wasted so much money on cheap diffusers before this.')))
})
