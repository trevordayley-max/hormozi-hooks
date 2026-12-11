// Round two of QA: long server text (QA-31), focus after Cancel (QA-35) and what was left of
// QA-14 (customer speech with no quotation marks) and QA-15 (reworded never claims).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { ClaudeError, requestClaude, generateHooks, serverMessage, validateSharpened, claimsCustomerSpeech, checkQuotations, speaksInFirstPerson } from '../src/lib/claude.js'
import { findNeverClaims } from '../src/lib/claims.js'
import { shouldReturnFocus } from '../src/lib/roving.js'
import { emptyFilters } from '../src/lib/taxonomy.js'
import { mulberry32 } from '../src/lib/generator.js'
import { fixtureTaxonomy, fixtureHooks } from './helpers.mjs'

const read = (rel) => fs.readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
const css = read('../src/styles.css')
const KEY = 'sk-ant-test-0000000000000000000000'
const rule = (selector) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const found = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(css)
  assert.ok(found, `the stylesheet has a rule for ${selector}`)
  return found[1]
}

/* ───────────── QA-31 ───────────── */

test('QA-31: text that can come from a server, from Claude or from a file wraps inside the screen', () => {
  for (const selector of ['.notice', '.toast', '.hook-text', '.hook-tag dd']) assert.match(rule(selector), /overflow-wrap:\s*anywhere/, `${selector} breaks a long unbroken run`)
  assert.match(rule('.notice'), /min-width:\s*0/)
  assert.match(rule('.notice'), /max-width:\s*100%/)
  assert.match(rule('.hook-tag'), /max-width:\s*100%/)
  assert.match(rule('.error-screen-details p'), /overflow-wrap:\s*anywhere/)
})

test('QA-31: a server message is capped whatever its shape', async () => {
  const path = 'output_config.format.schema.properties.hooks.items.properties.personas.items.enum: value_not_supported_for_this_particular_model_configuration_at_all'
  assert.equal(serverMessage({ error: { error: { message: path } } }), path, 'a real validation path is shown whole')
  for (const message of ['x'.repeat(300), 'y'.repeat(5000), `${'word '.repeat(400)}`, `https://example.com/${'a/'.repeat(400)}`]) {
    const shown = serverMessage({ error: { error: { message } } })
    assert.ok(shown.length <= 243, `${shown.length} characters`)
    assert.ok(shown.endsWith('...'))
  }
  // The same cap through the real request path, for a 400 and for any other status.
  for (const status of [400, 413, 418, 500]) {
    const fetchImpl = async () => new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'z'.repeat(3000) } }), { status, headers: { 'content-type': 'application/json' } })
    await assert.rejects(requestClaude({ apiKey: KEY, system: 's', user: 'u', schema: {}, fetchImpl, maxRetries: 0 }), (e) => {
      assert.ok(e instanceof ClaudeError)
      assert.ok(e.message.length < 520, `status ${status}: the whole notice is ${e.message.length} characters`)
      assert.ok(!/z{250}/.test(e.message), `status ${status}: no run of 250 characters reaches the page`)
      return true
    })
  }
})

/* ───────────── QA-35 ───────────── */

test('QA-35: focus goes back to the button that started the request only when it was really lost', () => {
  const body = { tag: 'body' }
  const target = { disabled: false }
  const other = { tag: 'a tab' }
  assert.equal(shouldReturnFocus({ wasOnControl: true, active: body, body, target }), true, 'Cancel had focus and is gone: focus fell to the body')
  assert.equal(shouldReturnFocus({ wasOnControl: true, active: null, body, target }), true)
  assert.equal(shouldReturnFocus({ wasOnControl: true, active: other, body, target }), false, 'the person already moved on')
  assert.equal(shouldReturnFocus({ wasOnControl: false, active: body, body, target }), false, 'focus was never on Cancel')
  assert.equal(shouldReturnFocus({ wasOnControl: true, active: body, body, target: null }), false)
  assert.equal(shouldReturnFocus({ wasOnControl: true, active: body, body, target: { disabled: true } }), false, 'a disabled button cannot take focus')
  assert.equal(shouldReturnFocus({ wasOnControl: true, active: target, body, target }), false)

  const wait = read('../src/components/AiWait.jsx')
  assert.match(wait, /returnFocus/)
  assert.match(wait, /shouldReturnFocus\(/)
  assert.match(read('../src/components/GenerateTab.jsx'), /<AiWait[^\n]*returnFocus=\{generateButton\}/)
  assert.match(read('../src/components/ReviewsTab.jsx'), /<AiWait[^\n]*returnFocus=\{sharpenButton\}/)
})

test('QA-35: a cancel pressed in the same instant the request starts is not missed', async () => {
  // The SDK is loaded on demand, so there is a moment between "Generate" and the request itself.
  let calls = 0
  const fetchImpl = (url, init) => {
    calls += 1
    return new Promise((resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))))
  }
  const controller = new AbortController()
  const started = Date.now()
  const pending = requestClaude({ apiKey: KEY, system: 's', user: 'u', schema: {}, fetchImpl, signal: controller.signal, timeoutMs: 1500 })
  controller.abort()
  await assert.rejects(pending, (e) => e instanceof ClaudeError && e.kind === 'cancelled')
  assert.ok(Date.now() - started < 1000, 'it did not wait for the time limit')
  assert.equal(calls, 0, 'nothing was sent')

  const again = new AbortController()
  const run = generateHooks({ hooks: fixtureHooks(), taxonomy: fixtureTaxonomy(), filters: emptyFilters(), count: 5, rng: mulberry32(7), maxRetries: 0, source: 'ai', apiKey: KEY, fetchImpl, signal: again.signal, timeoutMs: 1500 })
  again.abort()
  const result = await run
  assert.equal(result.errorKind, 'cancelled')
  assert.equal(result.hooks.length, 5)
  assert.equal(calls, 0)
})

/* ───────────── QA-14, what was left ───────────── */

const quotes = () => [
  { index: 0, text: 'I used to dread receptions with black ceilings.', quote: { reviewId: 'r1', product: 'MagSphere', personas: ['p-wedding'], rating: 5 }, theme: { id: 'angle:a-speed', label: 'Speed on set', angle: 'a-speed', painPoint: '' } },
  { index: 1, text: 'The magnets hold through a whole wedding day.', quote: { reviewId: 'r2', product: 'MagGrip', personas: [], rating: 5 }, theme: { id: 'angle:a-speed', label: 'Speed on set', angle: 'a-speed', painPoint: '' } },
]
const item = (text, quoteIndex = 0) => ({ text, quoteIndex, format: 'f-claim', tone: 't-bold', needsProof: false })
const sharpen = (lines) => validateSharpened({ hooks: lines.map((line) => item(line)) }, { quotes: quotes(), taxonomy: fixtureTaxonomy() })

test('QA-14: a line that hands words to a customer without quoting the review is dropped', () => {
  const critic = [
    'Her words: *this dome rescued my whole busy season* and she meant it.',
    'According to one wedding shooter, nothing else even comes close.',
    'Real customer, real words: best light I ever had at a wedding.',
  ]
  const more = [
    "Best light I ever had at a wedding, says one bride's photographer.",
    'Overheard at a reception: this dome saved my night.',
    'Five star review: softest flash of my career.',
    'Changed my receptions forever is how one owner put it.',
    'Testimonial time: my flash finally looks like window light.',
    'The reviews call it a reception saver.',
    'Straight from a recent five star review.',
    'Verdict: the softest flash in the bag.',
    'In his own words, it never leaves the bag.',
    'Customer feedback keeps pointing at the magnets.',
    '_Nothing else even comes close_ and that is the whole pitch.',
    'She called it ~a total miracle worker~ for receptions.',
  ]
  for (const line of [...critic, ...more]) {
    const result = sharpen([line])
    assert.equal(result.hooks.length, 0, `still shown: ${line}`)
    assert.equal(result.fabricated + result.unquoted, 1, `counted as left out: ${line}`)
  }
  const all = sharpen([...critic, ...more, 'Stop fighting dark ceilings at every single reception.'])
  assert.deepEqual(all.hooks.map((h) => h.text), ['Stop fighting dark ceilings at every single reception.'])
  assert.equal(all.fabricated + all.unquoted, critic.length + more.length)
})

test('QA-14: ordinary written lines are not mistaken for customer speech', () => {
  const honest = [
    'Stop fighting dark ceilings at every single reception.',
    'Your flash is not the problem. Your modifier is.',
    'Wedding photographers: stop taping gels to speedlights.',
    'In other words, soft light without a ceiling.',
    'Say goodbye to velcro straps.',
    'Tell the ceiling you do not need it.',
    'One magnet. Every modifier. Ten seconds.',
    'Reviewing your reception shots should not hurt.',
  ]
  for (const line of honest) assert.equal(claimsCustomerSpeech(line), false, line)
  assert.equal(sharpen(honest).hooks.length, honest.length)
})

test('QA-14: emphasis marks around a phrase count as quotation marks', () => {
  const source = ['I used to dread receptions with black ceilings.']
  const real = checkQuotations('Remember *I used to dread receptions* and smile.', source)
  assert.deepEqual(real, { ok: true, text: 'Remember "I used to dread receptions" and smile.', quoted: 1, repaired: true })
  assert.equal(checkQuotations('Remember *I always loved receptions* and smile.', source).ok, false)
  assert.equal(checkQuotations('Remember __this changed my whole career__ and smile.', source).ok, false)
  // One stressed word is only stress: the marks go and nothing is presented as a quotation.
  assert.deepEqual(checkQuotations('Soft light, *no* ceiling needed.', source), { ok: true, text: 'Soft light, no ceiling needed.', quoted: 0, repaired: true })
  // A real verbatim phrase in emphasis is shown in quotation marks and needs proof.
  const kept = sharpen(['Black ceilings? *I used to dread receptions* no more.'])
  assert.equal(kept.hooks.length, 1)
  assert.equal(kept.hooks[0].text, 'Black ceilings? "I used to dread receptions" no more.')
  assert.equal(kept.hooks[0].needsProof, true)
  assert.equal(kept.repaired, 1)
})

test('QA-14: a first person line with no quotation marks carries Needs proof', () => {
  assert.equal(speaksInFirstPerson('Best light I ever had at a wedding.'), true)
  assert.equal(speaksInFirstPerson("I've stopped dreading receptions."), true)
  assert.equal(speaksInFirstPerson('My reception light finally behaves.'), true)
  assert.equal(speaksInFirstPerson('Time to shine in dim rooms.'), false)
  assert.equal(speaksInFirstPerson('Imagine soft light without a ceiling.'), false)
  const result = sharpen(['Best light I ever had at a wedding.', 'Soft light without a ceiling.'])
  assert.equal(result.hooks.length, 2)
  assert.equal(result.hooks[0].needsProof, true)
  assert.equal(result.hooks[1].needsProof, false)
})

/* ───────────── QA-15, what was left ───────────── */

test('QA-15: reworded never claims are caught', () => {
  const reworded = [
    ['Whatever flash you own, it fits. Done.', 'fits-everything'],
    ['Made for every flash in your bag.', 'fits-everything'],
    ["No flash it won't fit.", 'fits-everything'],
    ['It fits whichever speedlight is in your hand.', 'fits-everything'],
    ['Backed for life, built for wedding season chaos.', 'lifetime-warranty'],
    ['Guaranteed forever.', 'lifetime-warranty'],
    ['A warranty that never expires.', 'lifetime-warranty'],
    ['Zero setup. Zero light lost.', 'no-light-loss'],
    ['Not a single stop lost.', 'no-light-loss'],
    ['Tough enough to outlive your camera bag.', 'indestructible'],
    ['Built to survive anything.', 'indestructible'],
    ['Stays on no matter what.', 'never-falls-off'],
    ['You can never lose a gel again.', 'cannot-be-lost'],
    ['These cannot be lost.', 'cannot-be-lost'],
    ['Fits every flash ever made, guaranteed unbreakable', 'fits-everything'],
    ['Works on Canon, Nikon, Sony, Godox and everything else.', 'fits-everything'],
    ['One modifier for all your flashes.', 'fits-everything'],
    ['Drop it, crush it, run it over. Still works.', 'indestructible'],
    ['Buy it once. Use it for the rest of your career.', 'indestructible'],
    ['The last modifier you will ever buy.', 'indestructible'],
    ['Magnets so strong it stays put through anything.', 'never-falls-off'],
    ['Soft light with no power penalty.', 'no-light-loss'],
    ['Half the price of a softbox, twice the light.', 'cheap'],
    ['Costs less than one lost booking.', 'cheap'],
  ]
  for (const [line, id] of reworded) assert.ok(findNeverClaims(line).some((f) => f.id === id), `${line} should trip ${id}`)
})

test('QA-15: harmless lines are no longer dropped, and the seed library stays clean', () => {
  const harmless = [
    'Never lose the first dance to a slow modifier again.',
    'Fits any budget? No. Worth it? Yes.',
    'Never lose a shot to a dead ceiling again.',
    'It fits every bag I own.',
    'Your flash will outlast the reception.',
    'Soft light for every flash photographer.',
    'A softbox costs more and does less.',
    'It is not cheap, and there is some light loss.',
    'Stop fighting dark ceilings at every single reception.',
  ]
  for (const line of harmless) assert.deepEqual(findNeverClaims(line), [], line)
  const library = JSON.parse(read('../src/data/hooks.json'))
  assert.deepEqual(library.filter((h) => findNeverClaims(h.text).length > 0).map((h) => h.text), [])
})
