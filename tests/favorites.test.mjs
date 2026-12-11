import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_FAVORITES,
  addFavoriteTo,
  favoriteId,
  favoriteSnapshot,
  hasFavorite,
  mergeFavorites,
  removeFavoriteFrom,
  sameFavorites,
  sanitizeFavorite,
  sanitizeFavorites,
} from '../src/lib/favorites.js'
import { hookToRow, hooksToCsv } from '../src/lib/exportHooks.js'
import { indexTaxonomy } from '../src/lib/taxonomy.js'
import { fixtureTaxonomy, hook } from './helpers.mjs'

test('favorite ids are unique for hooks that share a long opening, and stable for the same hook', () => {
  const opening = 'The reception will not wait for your speedring so stop fighting the softbox and'
  const a = `${opening} shoot`
  const b = `${opening} breathe`
  const c = `${opening} go home early`
  assert.ok(opening.length > 60)
  const ids = [a, b, c].map(favoriteId)
  assert.equal(new Set(ids).size, 3, ids.join(' '))
  assert.equal(favoriteId(a), favoriteId({ text: a }))
  assert.equal(favoriteId(a), favoriteId(`  ${a.toUpperCase()}!! `), 'same hook, same id')
  for (const id of ids) assert.match(id, /^fav-[0-9a-z]+$/)
  // No collisions across a few thousand lines that differ only at the very end.
  const many = new Set(Array.from({ length: 5000 }, (_, i) => favoriteId(`${opening} number ${i}`)))
  assert.equal(many.size, 5000)
  const list = [a, b, c].reduce((favorites, text, i) => addFavoriteTo(favorites, hook(text), i + 1), [])
  assert.equal(list.length, 3)
  assert.equal(new Set(list.map((h) => h.id)).size, 3)
})

test('a stored favorite is forced into the shape the app renders', () => {
  const clean = sanitizeFavorite({ text: 'A saved hook', source: 'review', quote: { a: 1 }, theme: 'T' })
  assert.deepEqual(clean, {
    id: favoriteId('A saved hook'),
    text: 'A saved hook',
    source: 'review',
    ai: false,
    personas: [],
    angle: '',
    painPoint: '',
    format: '',
    tone: '',
    product: '',
    needsProof: false,
    score: null,
    quote: '',
    theme: 'T',
    savedAt: 0,
  })
  const odd = sanitizeFavorite({
    text: '  Another saved hook  ',
    source: 'evil',
    ai: 'yes',
    personas: 'wedding',
    angle: { id: 'x' },
    painPoint: 7,
    format: ['f'],
    tone: null,
    product: () => 1,
    needsProof: 'true',
    score: '9',
    quote: 12,
    theme: { label: 'x' },
    savedAt: 'yesterday',
    id: { toString: null },
    extra: '<img src=x onerror=alert(1)>',
    __proto__: { polluted: true },
  })
  assert.equal(odd.text, 'Another saved hook')
  assert.equal(odd.source, 'library')
  assert.equal(odd.ai, false)
  assert.deepEqual(odd.personas, ['wedding'])
  for (const field of ['angle', 'painPoint', 'format', 'tone', 'product', 'quote', 'theme']) assert.equal(odd[field], '', field)
  assert.equal(odd.needsProof, false)
  assert.equal(odd.score, null)
  assert.equal(odd.savedAt, 0)
  assert.equal(typeof odd.id, 'string')
  assert.ok(!('extra' in odd) && !('polluted' in odd))
  assert.deepEqual(sanitizeFavorite({ text: 'Mixed personas here', personas: ['p-wedding', 3, null, { a: 1 }, '', 'p-wedding', 'p-sports'] }).personas, ['p-wedding', 'p-sports'])
  for (const score of [NaN, Infinity, -1, 11, '7', null]) assert.equal(sanitizeFavorite({ text: 'Scored hook', score }).score, null)
  assert.equal(sanitizeFavorite({ text: 'Scored hook', score: 8.5 }).score, 8.5)
  // Review hooks quote customers word for word, so the text itself is never rewritten.
  const quoted = 'Lost in the dark? "I lost one   in a dark hall"'
  assert.equal(sanitizeFavorite({ text: quoted }).text, quoted)
})

test('entries that cannot be a favorite are skipped and counted, whatever the stored value is', () => {
  for (const bad of [null, undefined, 7, 'text', true, [], ['a'], {}, { text: '' }, { text: '   ' }, { text: 42 }, { text: { a: 1 } }, { text: ['a'] }, { text: '...' }]) {
    assert.equal(sanitizeFavorite(bad), null, JSON.stringify(bad))
  }
  const stored = [
    { text: 'A saved hook', source: 'review', quote: { a: 1 }, theme: 'T' },
    null,
    'a string',
    42,
    { text: 99 },
    [1, 2],
    { text: 'a saved HOOK!' },
    { text: 'Second hook', personas: 'wedding' },
  ]
  const { favorites, skipped } = sanitizeFavorites(stored)
  assert.deepEqual(favorites.map((h) => h.text), ['A saved hook', 'Second hook'])
  assert.equal(skipped, 5)
  for (const notAList of [{ a: 1 }, 'favorites', 7, true]) assert.deepEqual(sanitizeFavorites(notAList), { favorites: [], skipped: 1 })
  for (const nothing of [null, undefined]) assert.deepEqual(sanitizeFavorites(nothing), { favorites: [], skipped: 0 })
  assert.deepEqual(sanitizeFavorites([]), { favorites: [], skipped: 0 })
  const huge = Array.from({ length: MAX_FAVORITES + 50 }, (_, i) => ({ text: `Saved hook number ${i} of many` }))
  assert.equal(sanitizeFavorites(huge).favorites.length, MAX_FAVORITES)
})

test('cleaned favorites export without throwing, and so do raw broken ones', () => {
  const index = indexTaxonomy(fixtureTaxonomy())
  const broken = { text: 'A saved hook', source: 'review', quote: { a: 1 }, theme: ['T'], personas: 'p-wedding', angle: 5, product: {}, score: '9', needsProof: 'no' }
  const row = hookToRow(broken, index)
  assert.deepEqual(row, ['A saved hook', 'Review sourced', 'Wedding', '', '', '', '', '', '', 'no', '', ''])
  assert.ok(row.every((cell) => typeof cell === 'string' || typeof cell === 'number'))
  assert.deepEqual(hookToRow({ text: 'x y', personas: { length: 2 } }, index)[2], '')
  assert.doesNotThrow(() => hooksToCsv(sanitizeFavorites([broken, { text: 'Second hook', personas: 'wedding' }]).favorites, index))
})

test('add, remove and has work on the normalised text', () => {
  const first = hook('Magnets beat velcro at every single wedding')
  let list = addFavoriteTo([], first, 100)
  assert.equal(list.length, 1)
  assert.equal(list[0].savedAt, 100)
  assert.equal(list[0].id, favoriteId(first))
  assert.equal(hasFavorite(list, { text: 'MAGNETS beat velcro, at every single wedding!' }), true)
  assert.equal(addFavoriteTo(list, { ...first, text: first.text.toUpperCase() }, 200), list, 'adding it again changes nothing')
  list = addFavoriteTo(list, hook('Tiny bag, big light, zero excuses'), 300)
  assert.deepEqual(list.map((h) => h.savedAt), [300, 100], 'newest first')
  assert.equal(addFavoriteTo(list, { text: '' }, 1), list)
  list = removeFavoriteFrom(list, { text: 'magnets beat velcro at every single wedding' })
  assert.deepEqual(list.map((h) => h.text), ['Tiny bag, big light, zero excuses'])
  assert.equal(favoriteSnapshot({ text: 12 }), null)
  const ai = favoriteSnapshot({ id: 'ai-1', text: 'An AI line worth keeping', source: 'ai', personas: ['p-wedding'], angle: 'a-speed', needsProof: true, nearMatch: { relaxed: ['tones'] } }, 5)
  assert.equal(ai.source, 'ai')
  assert.equal(ai.needsProof, true)
  assert.ok(!('nearMatch' in ai), 'only the stored fields are kept')
})

test('two tabs: merging keeps every hook from both lists, newest first, with no repeats', () => {
  const a = addFavoriteTo([], hook('Saved in tab A before anything else'), 100)
  const fromA = addFavoriteTo(a, hook('Saved in tab A a little later'), 300)
  const fromB = addFavoriteTo(a, hook('Saved in tab B in between'), 200)
  const merged = mergeFavorites(fromA, fromB)
  assert.deepEqual(merged.map((h) => h.text), ['Saved in tab A a little later', 'Saved in tab B in between', 'Saved in tab A before anything else'])
  assert.equal(sameFavorites(merged, mergeFavorites(fromB, fromA)), true, 'the order of the tabs does not matter')
  assert.deepEqual(mergeFavorites([], fromB), fromB)
  assert.deepEqual(mergeFavorites(fromA, []), fromA)
  assert.equal(sameFavorites(fromA, fromB), false)
  assert.equal(sameFavorites(fromA, [...fromA]), true)
  assert.equal(sameFavorites(fromA, fromA.slice(1)), false)
})
