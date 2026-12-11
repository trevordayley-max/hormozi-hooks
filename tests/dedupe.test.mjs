import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hookKey, tokenSet, similarity, duplicateKind, isDuplicate, dedupeHooks, findDuplicatePairs, createDeduper } from '../src/lib/dedupe.js'
import { normalizeText } from '../src/lib/text.js'

test('normalizeText ignores case, punctuation, accents and spacing', () => {
  assert.equal(normalizeText("  Your FLASH isn't   the problem!! "), 'your flash isnt the problem')
  assert.equal(normalizeText('Café “quotes”'), 'cafe quotes')
  assert.equal(hookKey({ text: 'Snap. Shoot. Done.' }), hookKey('snap shoot done'))
})

test('exact duplicates differ only in case, punctuation or whitespace', () => {
  assert.equal(duplicateKind('Your flash is not the problem.', 'your FLASH is not the problem'), 'exact')
  assert.equal(duplicateKind('Stop. Wrestling. Softboxes.', 'stop wrestling softboxes'), 'exact')
})

test('near duplicates share most of their words', () => {
  const a = "Your flash isn't the problem. Your modifier is."
  const b = "Your flash isn't the problem. Your modifier is, though."
  assert.equal(duplicateKind(a, b), 'near')
  assert.equal(duplicateKind('How many shots did you miss wrestling a softbox?', 'How many shots did you miss wrestling softboxes?'), 'near')
})

test('different ideas are not flagged', () => {
  assert.equal(duplicateKind('How many shots did you miss wrestling a softbox?', 'POV: the first dance starts and your gel is already on.'), null)
  assert.equal(duplicateKind('Stop wrestling your softbox', 'Start loving your softbox'), null)
  assert.equal(isDuplicate('Snap on. Shoot.', 'Snap off. Pack.'), false, 'very short lines need an exact match')
})

test('similarity is a Jaccard score', () => {
  assert.equal(similarity(tokenSet('a b c d'), tokenSet('a b c d')), 1)
  assert.equal(similarity(tokenSet('a b c d'), tokenSet('e f g h')), 0)
  assert.equal(similarity(tokenSet('a b c d'), tokenSet('a b x y')), 2 / 6)
  assert.equal(similarity(new Set(), tokenSet('a')), 0)
})

test('dedupeHooks keeps the first occurrence and reports what it removed', () => {
  const hooks = [
    { id: 1, text: 'Setup should take a snap, not a second shooter.' },
    { id: 2, text: 'setup should take a snap not a second shooter' },
    { id: 3, text: 'Setup should take a snap, not a second shooter, ever.' },
    { id: 4, text: 'Built for the bottom of your camera bag.' },
  ]
  const { hooks: kept, removed } = dedupeHooks(hooks)
  assert.deepEqual(kept.map((h) => h.id), [1, 4])
  assert.deepEqual(removed.map((r) => [r.hook.id, r.kind]), [[2, 'exact'], [3, 'near']])
  assert.equal(removed[0].duplicateOf.id, 1)
})

test('dedupeHooks also checks against an existing list', () => {
  const library = [{ text: 'Built for the bottom of your camera bag.' }]
  const { hooks: kept, removed } = dedupeHooks([{ text: 'BUILT for the bottom of your camera bag' }, { text: 'Flash, minus the fear.' }], { against: library })
  assert.equal(kept.length, 1)
  assert.equal(kept[0].text, 'Flash, minus the fear.')
  assert.equal(removed.length, 1)
})

test('findDuplicatePairs lists every clashing pair', () => {
  const pairs = findDuplicatePairs([{ text: 'One two three four five' }, { text: 'Completely different words here now' }, { text: 'one two three four five!' }])
  assert.equal(pairs.length, 1)
  assert.equal(pairs[0].kind, 'exact')
})

test('createDeduper finds near matches added earlier', () => {
  const d = createDeduper()
  d.add('What if your whole lighting kit fit in a jacket pocket?')
  assert.equal(d.find('What if your whole lighting kit fit in your jacket pocket?').kind, 'near')
  assert.equal(d.find('Orange room, blue flash, hours of color correction.'), null)
  assert.equal(d.find('   ').kind, 'empty')
})
