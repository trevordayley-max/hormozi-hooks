import test from 'node:test'
import assert from 'node:assert/strict'
import { findNeverClaims, assertsNeverClaim, describeNeverClaims, NEVER_CLAIM_RULES } from '../src/lib/claims.js'

const ids = (text) => findNeverClaims(text).map((f) => f.id)

test('never claim guard: catches each claim on the research list', () => {
  const cases = [
    ['Fits every flash ever made, guaranteed unbreakable', ['fits-everything', 'indestructible']],
    ['One system now fits every flash I own, and it all stacks.', ['fits-everything']],
    ['It works with any speedlight you already have.', ['fits-everything']],
    ['Universal fit for your whole bag', ['fits-everything']],
    ['These things are indestructible.', ['indestructible']],
    ['Bulletproof silicone that you cannot break.', ['indestructible']],
    ['Comes with a lifetime warranty.', ['lifetime-warranty']],
    ['Guaranteed for life.', ['lifetime-warranty']],
    ['It never falls off, even on the dance floor.', ['never-falls-off']],
    ['The sphere has not come off once in two seasons.', ['never-falls-off']],
    ['Safe for newborn eyes.', ['newborn-safety']],
    ['The baby slept right through every pop.', ['newborn-safety']],
    ['It won’t wake the baby.', ['newborn-safety']],
    ['So cheap for what you get.', ['cheap']],
    ['The most affordable way into flash.', ['cheap']],
    ['The cheapest way to get soft light.', ['cheap']],
    ['A cheap way to fix harsh flash.', ['cheap']],
    ['Soft light with no light loss.', ['no-light-loss']],
    ['It does not cost you a single stop.', ['no-light-loss']],
    ['Softer light than the Gary Fong Lightsphere.', ['beats-competitor']],
    ['Way better than my Godox AK-R1 kit.', ['beats-competitor']],
    ['You can never lose a gel again.', ['cannot-be-lost']],
    ['Works great on my AD200 Pro II.', ['ad200-pro-ii']],
  ]
  for (const [text, expected] of cases) {
    const got = ids(text)
    for (const id of expected) assert.ok(got.includes(id), `"${text}" should trip ${id}, got [${got}]`)
    assert.equal(assertsNeverClaim(text), true)
  }
})

test('never claim guard: honest lines and denials pass', () => {
  const clean = [
    'I used to dread receptions with black ceilings.',
    'It is not cheap, but I stopped buying replacements.',
    'It fits my round head flash and my old speedlight.',
    'It squashes flat in my bag and springs back.',
    'I have dropped it, sat on it and crushed it in my bag for two seasons.',
    'I wasted so much money on cheap diffusers before this.',
    'The magnets hold the diffuser on in wind that used to destroy my umbrellas.',
    'A hundred bucks for rubber? I get it now.',
    'It fell off once when a guest bumped me.',
    'The newborn session went smoothly and the parents were happy.',
    'I lost one gel in a dark venue, which was my own fault.',
    'It is like carrying a small window in my bag.',
    '',
    null,
  ]
  for (const text of clean) assert.deepEqual(ids(text), [], `"${text}" should be clean`)
})

test('never claim guard: every rule has an id, a label and at least one pattern', () => {
  const seen = new Set()
  for (const rule of NEVER_CLAIM_RULES) {
    assert.ok(rule.id && rule.label && rule.patterns.length > 0)
    assert.equal(seen.has(rule.id), false)
    seen.add(rule.id)
    assert.doesNotMatch(rule.label, /[‒-―]/)
  }
})

test('describeNeverClaims joins labels in plain words', () => {
  assert.equal(describeNeverClaims([]), '')
  assert.equal(describeNeverClaims(findNeverClaims('Lifetime warranty.')), 'lifetime warranty')
  assert.equal(describeNeverClaims(findNeverClaims('Fits every flash ever made, guaranteed unbreakable')), 'fits every flash and indestructible or unbreakable')
})
