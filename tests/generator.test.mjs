import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateOffline, filterHooks, countMatches, mulberry32, shuffle, describeRelaxed, sortHooks, clampCount } from '../src/lib/generator.js'
import { DIMENSIONS, emptyFilters, matchesFilters, failedDims, pruneFilters, toggleFilter, findEntryByHints, normalizeTaxonomy } from '../src/lib/taxonomy.js'
import { findDuplicatePairs, hookKey } from '../src/lib/dedupe.js'
import { fixtureHooks, fixtureTaxonomy, hook, realHooks, realTaxonomy } from './helpers.mjs'

const filters = (overrides = {}) => ({ ...emptyFilters(), ...overrides })

test('no filters matches everything', () => {
  const hooks = fixtureHooks()
  assert.equal(countMatches(hooks, emptyFilters()), hooks.length)
})

test('filters are OR inside a dimension and AND across dimensions', () => {
  const hooks = fixtureHooks()
  const wedding = filterHooks(hooks, filters({ personas: ['p-wedding'] }))
  assert.equal(wedding.length, 8)
  const two = filterHooks(hooks, filters({ personas: ['p-wedding', 'p-newborn'] }))
  assert.equal(two.length, 16)
  const narrow = filterHooks(hooks, filters({ personas: ['p-wedding'], formats: ['f-question'] }))
  assert.ok(narrow.length > 0 && narrow.length < wedding.length)
  for (const h of narrow) {
    assert.ok(h.personas.includes('p-wedding'))
    assert.equal(h.format, 'f-question')
  }
})

test('a hook with several personas matches any of them', () => {
  const h = hook('Two personas on one hook here', { personas: ['p-wedding', 'p-sports'] })
  assert.ok(matchesFilters(h, filters({ personas: ['p-sports'] })))
  assert.ok(!matchesFilters(h, filters({ personas: ['p-newborn'] })))
})

test('generateOffline returns N unique exact matches when enough exist', () => {
  const hooks = fixtureHooks()
  const result = generateOffline({ hooks, filters: filters({ personas: ['p-wedding'] }), count: 5, rng: mulberry32(1) })
  assert.equal(result.hooks.length, 5)
  assert.equal(result.exactUsed, 5)
  assert.equal(result.nearUsed, 0)
  assert.equal(result.exactAvailable, 8)
  assert.equal(new Set(result.hooks.map((h) => h.id)).size, 5)
  for (const h of result.hooks) {
    assert.ok(h.personas.includes('p-wedding'))
    assert.equal(h.nearMatch, undefined)
    assert.equal(h.source, 'library')
  }
})

test('quantity is clamped to 1..50', () => {
  assert.equal(clampCount(0), 1)
  assert.equal(clampCount(999), 50)
  assert.equal(clampCount('12'), 12)
  assert.equal(clampCount('abc'), 1)
  const hooks = fixtureHooks()
  assert.equal(generateOffline({ hooks, filters: emptyFilters(), count: 500 }).hooks.length, hooks.length)
})

test('near matches fill the gap and say which filter was relaxed', () => {
  const hooks = fixtureHooks()
  const f = filters({ personas: ['p-wedding'], tones: ['t-bold'] })
  const exact = filterHooks(hooks, f)
  assert.ok(exact.length > 0 && exact.length < 10, 'fixture should have only a few exact matches')
  const result = generateOffline({ hooks, filters: f, count: 10, rng: mulberry32(7) })
  assert.equal(result.hooks.length, 10)
  assert.equal(result.exactUsed, exact.length)
  assert.equal(result.nearUsed, 10 - exact.length)
  // Exact matches come first.
  result.hooks.slice(0, exact.length).forEach((h) => assert.equal(h.nearMatch, undefined))
  for (const h of result.hooks.slice(exact.length)) {
    assert.ok(h.nearMatch, 'filler hooks are marked')
    assert.ok(h.nearMatch.relaxed.length >= 1)
    // The label must be truthful: the hook fails exactly the dimensions listed.
    assert.deepEqual(h.nearMatch.relaxed, failedDims(h, f).map((d) => d.key))
  }
})

test('one filter is relaxed at a time, cheapest first', () => {
  const hooks = fixtureHooks()
  const f = filters({ personas: ['p-wedding'], tones: ['t-bold'] })
  const result = generateOffline({ hooks, filters: f, count: 50, rng: mulberry32(3) })
  const sizes = result.hooks.filter((h) => h.nearMatch).map((h) => h.nearMatch.relaxed.length)
  assert.deepEqual(sizes, [...sizes].sort((a, b) => a - b), 'hooks that miss one filter come before hooks that miss two')
  const firstNear = result.hooks.find((h) => h.nearMatch)
  assert.deepEqual(firstNear.nearMatch.relaxed, ['tones'], 'tone is given up before persona')
})

test('filters that match nothing still return near matches, all marked', () => {
  const hooks = fixtureHooks()
  const f = filters({ personas: ['p-wedding'], angles: ['a-durability'] })
  assert.equal(filterHooks(hooks, f).length, 0, 'fixture has no wedding + durability hook')
  const result = generateOffline({ hooks, filters: f, count: 6, rng: mulberry32(5) })
  assert.equal(result.exactUsed, 0)
  assert.equal(result.hooks.length, 6)
  assert.ok(result.hooks.every((h) => h.nearMatch))
})

test('an empty library returns nothing and reports the shortfall', () => {
  const result = generateOffline({ hooks: [], filters: emptyFilters(), count: 5 })
  assert.deepEqual(result.hooks, [])
  assert.equal(result.shortBy, 5)
})

test('regenerate gives a fresh draw when the pool is large enough', () => {
  const hooks = fixtureHooks()
  const first = generateOffline({ hooks, filters: emptyFilters(), count: 8, rng: mulberry32(11) })
  const avoidKeys = new Set(first.hooks.map(hookKey))
  const second = generateOffline({ hooks, filters: emptyFilters(), count: 8, rng: mulberry32(11), avoidKeys })
  const overlap = second.hooks.filter((h) => avoidKeys.has(hookKey(h)))
  assert.equal(overlap.length, 0, '24 hooks is enough for two draws of 8 with no repeats')
})

test('duplicates inside the library are removed from a draw and counted', () => {
  const hooks = [
    hook('Setup should take a snap, not a second shooter.'),
    hook('setup should take a snap not a second shooter'),
    hook('Setup should take a snap, not a second shooter, ever.'),
    hook('Built for the bottom of your camera bag.'),
  ]
  const result = generateOffline({ hooks, filters: emptyFilters(), count: 10, rng: mulberry32(2) })
  assert.equal(result.hooks.length, 2)
  assert.equal(result.duplicatesRemoved, 2)
})

test('hooks listed in exclude are never drawn again', () => {
  const hooks = fixtureHooks()
  const exclude = hooks.slice(0, 20)
  const result = generateOffline({ hooks, filters: emptyFilters(), count: 50, exclude })
  assert.equal(result.hooks.length, 4)
  assert.equal(result.duplicatesRemoved, 20)
})

test('shuffle is a permutation and is repeatable with a seed', () => {
  const list = Array.from({ length: 30 }, (_, i) => i)
  const a = shuffle(list, mulberry32(9))
  const b = shuffle(list, mulberry32(9))
  assert.deepEqual(a, b)
  assert.notDeepEqual(a, list)
  assert.deepEqual([...a].sort((x, y) => x - y), list)
})

test('describeRelaxed and sortHooks', () => {
  assert.equal(describeRelaxed(['tones']), 'tone')
  assert.equal(describeRelaxed(['tones', 'formats']), 'format and tone')
  assert.equal(describeRelaxed(['personas', 'angles', 'tones']), 'persona, angle and tone')
  const sorted = sortHooks([hook('low score here ok', { score: 3 }), hook('no score here ok', { score: null }), hook('high score here ok', { score: 9 })], 'score')
  assert.deepEqual(sorted.map((h) => h.score), [9, 3, null])
})

test('taxonomy helpers cope with stale ids and odd data', () => {
  const taxonomy = fixtureTaxonomy()
  assert.deepEqual(pruneFilters(filters({ personas: ['p-wedding', 'gone'], tones: ['nope'] }), taxonomy).personas, ['p-wedding'])
  assert.deepEqual(toggleFilter(emptyFilters(), 'tones', 't-bold').tones, ['t-bold'])
  assert.deepEqual(toggleFilter(filters({ tones: ['t-bold'] }), 'tones', 't-bold').tones, [])
  assert.equal(findEntryByHints(taxonomy.formats, ['testimonial']), 'f-testimonial')
  assert.equal(findEntryByHints(taxonomy.formats, ['pain', 'callout']), 'f-pain')
  assert.equal(findEntryByHints(taxonomy.formats, ['hologram']), '')
  const messy = normalizeTaxonomy({ personas: [{ id: 'a' }, { id: 'a', label: 'dup' }, null, { label: 'no id' }], tones: 'not a list' })
  assert.deepEqual(messy.personas, [{ id: 'a', label: 'a', description: '' }])
  assert.deepEqual(messy.tones, [])
})

/* The real data files. These run against whatever is in src/data today and must keep passing
   when the placeholder library is replaced by the full one. */

test('real data: every dimension has entries and every hook matches the empty filter', () => {
  const taxonomy = realTaxonomy()
  for (const dim of DIMENSIONS) assert.ok(taxonomy[dim.key].length > 0, `${dim.key} is not empty`)
  const hooks = realHooks()
  assert.ok(hooks.length >= 1)
  assert.equal(countMatches(hooks, emptyFilters()), hooks.length)
})

test('real data: generation honours filters for every taxonomy entry', () => {
  const taxonomy = realTaxonomy()
  const hooks = realHooks()
  for (const dim of DIMENSIONS) {
    for (const entry of taxonomy[dim.key]) {
      const f = filters({ [dim.key]: [entry.id] })
      const available = countMatches(hooks, f)
      const result = generateOffline({ hooks, filters: f, count: 10, rng: mulberry32(42) })
      assert.equal(result.hooks.length, Math.min(10, hooks.length), `${dim.key}=${entry.id} returns as many hooks as the library allows`)
      assert.equal(result.exactUsed, Math.min(10, available))
      assert.equal(findDuplicatePairs(result.hooks).length, 0)
      for (const h of result.hooks) {
        assert.equal(Boolean(h.nearMatch), !matchesFilters(h, f), 'near match flag is truthful')
      }
    }
  }
})

test('real data: asking for 50 never returns duplicates or more than 50', () => {
  const hooks = realHooks()
  const result = generateOffline({ hooks, filters: emptyFilters(), count: 50, rng: mulberry32(8) })
  assert.ok(result.hooks.length <= 50)
  assert.equal(result.hooks.length, Math.min(50, hooks.length))
  assert.equal(new Set(result.hooks.map(hookKey)).size, result.hooks.length)
})
