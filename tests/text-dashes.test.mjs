import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hasDash, quotationSpans, hasStrayQuoteMark, stripDashes } from '../src/lib/text.js'
import { readJson } from './helpers.mjs'

const cp = (...codes) => String.fromCodePoint(...codes)
const DASHES = { figure: cp(0x2012), en: cp(0x2013), em: cp(0x2014), bar: cp(0x2015), minus: cp(0x2212), bullet: cp(0x2043), hyphen: cp(0x2010), nbHyphen: cp(0x2011), fullwidth: cp(0xff0d) }

test('hasDash sees every dash character and the double hyphen', () => {
  for (const [name, dash] of Object.entries(DASHES)) assert.equal(hasDash(`before${dash}after`), true, name)
  assert.equal(hasDash('Bounce light -- anywhere'), true)
  assert.equal(hasDash('before---after'), true)
  assert.equal(hasDash('A well-lit room, on-camera flash'), false, 'a plain hyphen in a compound is fine')
  assert.equal(hasDash(''), false)
  assert.equal(hasDash(null), false)
})

test('stripDashes never leaves a dash and never glues two words together', () => {
  const cases = [
    [`Light${DASHES.bar}shaped${DASHES.figure}fast${DASHES.minus}every${DASHES.bullet}time for real.`, 'Light, shaped-fast-every-time for real.'],
    ['Bounce light -- anywhere -- with no ceiling.', 'Bounce light, anywhere, with no ceiling.'],
    ['Bounce light--anywhere', 'Bounce light, anywhere'],
    [`Set up in seconds${DASHES.em}not minutes`, 'Set up in seconds, not minutes'],
    [`Set up in seconds ${DASHES.em} not minutes`, 'Set up in seconds, not minutes'],
    [`Really ${DASHES.en} done`, 'Really, done'],
    [`Done ${DASHES.figure} for good`, 'Done, for good'],
    [`Soft light ${DASHES.minus} no softbox`, 'Soft light, no softbox'],
    [`3${DASHES.en}5 stops`, '3 to 5 stops'],
    [`3 ${DASHES.en} 5 stops`, '3 to 5 stops'],
    [`Minus ${DASHES.minus}3 stops`, 'Minus -3 stops'],
    [`${DASHES.em} A leading dash`, 'A leading dash'],
    [`${DASHES.bullet} A bullet`, 'A bullet'],
    [`Ends with a dash ${DASHES.em}`, 'Ends with a dash'],
    [`Wait. ${DASHES.em} Then shoot.`, 'Wait. Then shoot.'],
    [`well${DASHES.nbHyphen}lit and on${DASHES.hyphen}camera`, 'well-lit and on-camera'],
    ['A well-lit room', 'A well-lit room'],
    ['Light - shaped', 'Light, shaped'],
  ]
  for (const [input, expected] of cases) {
    const out = stripDashes(input)
    assert.equal(out, expected, JSON.stringify(input))
    assert.equal(hasDash(out), false, `still has a dash: ${out}`)
  }
  // No letter ends up directly against a letter that a dash used to separate.
  for (const dash of Object.values(DASHES)) {
    const out = stripDashes(`first${dash}second and third ${dash} fourth`)
    assert.doesNotMatch(out, /firstsecond|thirdfourth/)
    assert.equal(hasDash(out), false)
  }
  assert.equal(stripDashes(null), '')
})

test('the seed library is still dash free under the wider rule', () => {
  for (const hook of readJson('src/data/hooks.json')) assert.equal(hasDash(hook.text), false, hook.text)
})

test('quotationSpans finds every quotation style and leaves apostrophes alone', () => {
  const lg = cp(0x00ab)
  const rg = cp(0x00bb)
  const texts = (s) => quotationSpans(s).map((span) => span.text)
  assert.deepEqual(texts('He said "one" and "two"'), ['one', 'two'])
  assert.deepEqual(texts(`${cp(0x201c)}curly double${cp(0x201d)} here`), ['curly double'])
  assert.deepEqual(texts(`${cp(0x201e)}low double${cp(0x201c)} here`), ['low double'])
  assert.deepEqual(texts(`${lg}it replaced my softbox${rg} last week`), ['it replaced my softbox'])
  assert.deepEqual(texts(`${rg}reversed${lg}`), ['reversed'])
  assert.deepEqual(texts(`${cp(0x2039)}single guillemets${cp(0x203a)}`), ['single guillemets'])
  assert.deepEqual(texts(`${cp(0x300c)}corner${cp(0x300d)}`), ['corner'])
  assert.deepEqual(texts("called it 'the best money I ever spent' and meant it"), ['the best money I ever spent'])
  assert.deepEqual(texts(`called it ${cp(0x2018)}the best${cp(0x2019)} and meant it`), ['the best'])
  assert.deepEqual(texts("said 'it's the best light I own' twice"), ["it's the best light I own"])
  assert.deepEqual(texts("Don't fear the dark. It's your light. Photographers' favorite."), [])
  assert.deepEqual(texts(`Don${cp(0x2019)}t fear it. It${cp(0x2019)}s fine.`), [])
  assert.deepEqual(texts(''), [])
  const span = quotationSpans('Go "now" then')[0]
  assert.deepEqual([span.start, span.end, span.single], [3, 8, false])
  assert.equal(quotationSpans("a 'b c' d")[0].single, true)
  assert.equal(hasStrayQuoteMark('An "open quote that never closes'), true)
  assert.equal(hasStrayQuoteMark(`An ${lg}open guillemet`), true)
  assert.equal(hasStrayQuoteMark('A "closed" one'), false)
  assert.equal(hasStrayQuoteMark("Don't worry"), false)
})
