// Rules that live in the UI layer: stale results, the slider's spoken value, text contrast and tap targets.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { filtersKey, resultsAreStale, quantityText } from '../src/lib/generator.js'
import { DIMENSIONS, emptyFilters } from '../src/lib/taxonomy.js'

const read = (rel) => fs.readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
const css = read('../src/styles.css')
const tokensCss = read('../public/assets/colors_and_type.css')
const generateTab = read('../src/components/GenerateTab.jsx')

test('QA-23: results are stale once the filters differ from the ones they were drawn with', () => {
  const [a, b] = DIMENSIONS
  const drawn = { ...emptyFilters(), [a.key]: new Set(['x', 'y']) }
  const key = filtersKey(drawn)
  assert.equal(resultsAreStale(key, drawn), false)
  assert.equal(resultsAreStale(key, { ...emptyFilters(), [a.key]: new Set(['y', 'x']) }), false, 'the order chips were pressed in does not matter')
  assert.equal(resultsAreStale(key, { ...emptyFilters(), [a.key]: ['x', 'y'] }), false, 'a list and a set mean the same')
  assert.equal(resultsAreStale(key, { ...emptyFilters(), [a.key]: new Set(['x']) }), true)
  assert.equal(resultsAreStale(key, { ...drawn, [b.key]: new Set(['z']) }), true)
  assert.equal(resultsAreStale(key, emptyFilters()), true)
  assert.equal(resultsAreStale(null, drawn), false, 'nothing drawn yet, nothing to call stale')
  assert.notEqual(filtersKey({ ...emptyFilters(), [a.key]: new Set(['x']) }), filtersKey({ ...emptyFilters(), [b.key]: new Set(['x']) }), 'the same id under another filter is another selection')
  assert.match(generateTab, /data-testid="stale-note"/)
  assert.match(generateTab, /data-testid="stale-regenerate"/)
})

test('QA-28: the slider says its value in words and the source control is a native radio group', () => {
  assert.equal(quantityText(1), '1 hook')
  assert.equal(quantityText(12), '12 hooks')
  assert.equal(quantityText(500), '50 hooks')
  assert.match(generateTab, /aria-valuetext=\{quantityText\(count\)\}/)
  const radios = generateTab.match(/type="radio"/g) || []
  assert.equal(radios.length, 2)
  assert.equal((generateTab.match(/name="hook-source"/g) || []).length, 2, 'both radios share one name, so the arrow keys switch between them')
  assert.match(generateTab, /<fieldset[\s\S]*<legend/)
  assert.doesNotMatch(generateTab, /role="radio"/, 'no hand made radios')
})

function tokens() {
  const map = new Map()
  for (const [, name, value] of tokensCss.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) if (!map.has(name)) map.set(name, value.replace(/\/\*.*?\*\//g, '').trim())
  return map
}
function resolve(value, map, depth = 0) {
  const ref = /^var\((--[\w-]+)\)$/.exec(value.trim())
  if (ref && depth < 5 && map.has(ref[1])) return resolve(map.get(ref[1]), map, depth + 1)
  return value.trim()
}
function luminance(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex)
  assert.ok(m, `expected a six digit hex colour, got ${hex}`)
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

test('QA-19: no text is set in a grey that fails 4.5 to 1 on the light backgrounds', () => {
  const map = tokens()
  const hex = (name) => resolve(`var(${name})`, map)
  const lightBackgrounds = ['--mm-white', '--mm-neutral-100', '--mm-neutral-150'].map(hex)
  // Every token a rule uses as a text colour, with the worst contrast it gets on a light background.
  const used = new Map()
  for (const [, name] of css.matchAll(/(?<![\w-])color\s*:\s*var\((--[\w-]+)\)/g)) used.set(name, null)
  assert.ok(used.size > 3, 'the stylesheet sets text colours through tokens')
  const failing = ['--mm-neutral-400', '--fg-3']
  for (const name of failing) {
    assert.ok(contrast(hex(name), hex('--mm-white')) < 4.5, `${name} really is too light for text`)
    assert.equal(used.has(name), false, `${name} must not be used as a text colour`)
  }
  // The lightest grey is for text on the dark surfaces only: the tab bar, the empty badge and the footer.
  const lightGreyRules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, , body]) => /(?<![\w-])color\s*:\s*var\(--mm-neutral-300\)/.test(body)).map(([, selector]) => selector.trim())
  for (const selector of lightGreyRules) assert.match(selector, /^\.(tab|tab-badge|site-footer)\b/, `${selector} uses the light grey for text on a light surface`)
  for (const dark of ['--mm-black', '--mm-neutral-600']) assert.ok(contrast(hex('--mm-neutral-300'), hex(dark)) >= 4.5)
  for (const name of ['--mm-neutral-500', '--fg-2']) {
    if (!map.has(name)) continue
    for (const bg of lightBackgrounds) assert.ok(contrast(hex(name), bg) >= 4.5, `${name} on ${bg} is ${contrast(hex(name), bg).toFixed(2)} to 1`)
  }
  // The count bubble on pain themes: white text on the dark error red, not the light one.
  const pain = /\.pain-count\s*\{([^}]*)\}/.exec(css)
  assert.ok(pain, 'the pain count rule exists')
  const background = /background(?:-color)?\s*:\s*var\((--[\w-]+)\)/.exec(pain[1])
  const text = /(?<![\w-])color\s*:\s*var\((--[\w-]+)\)/.exec(pain[1])
  assert.ok(background && text)
  assert.ok(contrast(hex(text[1]), hex(background[1])) >= 4.5, `pain count is ${contrast(hex(text[1]), hex(background[1])).toFixed(2)} to 1`)
  assert.ok(contrast(hex('--mm-white'), hex('--mm-error')) < 4.5, 'the lighter error red would fail, which is why the dark one is used')
})

test('QA-28: touch screens get 44 px chips and link buttons', () => {
  const coarse = /@media \(pointer: coarse\)\s*\{([\s\S]*?)\n\}/.exec(css)
  assert.ok(coarse, 'there is a rule block for coarse pointers')
  assert.match(coarse[1], /\.chip\s*\{[^}]*min-height:\s*44px/)
  assert.match(coarse[1], /\.link-button\s*\{[^}]*min-height:\s*44px/)
  assert.match(css, /\.skip-link[^{]*\{[^}]*min-height:\s*44px/)
})
