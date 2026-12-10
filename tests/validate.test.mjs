import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { validateHooks } from '../scripts/validate-hooks.mjs'
import { fixtureTaxonomy, fixtureHooks, hook, readJson, root } from './helpers.mjs'

const taxonomy = fixtureTaxonomy()

test('a clean library has no errors', () => {
  const result = validateHooks(fixtureHooks(), taxonomy, { minHooks: 10 })
  assert.deepEqual(result.errors, [])
  assert.equal(result.count, 24)
  assert.ok(result.stats.min > 0 && result.stats.max >= result.stats.median)
})

test('schema problems are reported per hook', () => {
  const bad = [
    hook('Fine line about a softbox on a windy beach'),
    hook('Unknown angle here for the grid', { angle: 'nope' }),
    hook('Too many personas on this gel line', { personas: ['p-wedding', 'p-newborn', 'p-sports', 'p-wedding'] }),
    hook('No personas at all for this snoot', { personas: [] }),
    hook('Score out of range for the dome', { score: 11 }),
    hook('Proof flag is a string on this strap', { needsProof: 'no' }),
    hook('Product missing from this bracket line', { product: undefined }),
    hook('   '),
    'not an object',
  ]
  const { errors } = validateHooks(bad, taxonomy, { minHooks: 1 })
  const text = errors.join('\n')
  assert.match(text, /angle has unknown id "nope"/)
  assert.match(text, /personas must be an array of 1 to 3 ids/)
  assert.match(text, /score must be a number from 1 to 10/)
  assert.match(text, /needsProof must be true or false/)
  assert.match(text, /product must be a string/)
  assert.match(text, /text must be a non empty string/)
  assert.match(text, /is not an object/)
  assert.equal(errors.length, 8)
})

test('repeated ids, duplicates, near duplicates and dashes are errors', () => {
  const a = hook('Your softbox should not need a second shooter to set up')
  const list = [
    a,
    { ...hook('Completely different line about gels and tungsten rooms'), id: a.id },
    hook('YOUR SOFTBOX should not need a second shooter to set up!'),
    hook('Your softbox should not need a second shooter to set it up'),
    hook('Snap it on — forget it is there'),
    hook('Pages 10–20 of the flash manual, deleted'),
  ]
  const text = validateHooks(list, taxonomy, { minHooks: 1 }).errors.join('\n')
  assert.match(text, /id repeats hook #1/)
  assert.match(text, /duplicate text/)
  assert.match(text, /near duplicate text/)
  assert.equal((text.match(/em dash or en dash/g) || []).length, 2)
})

test('thin coverage and a small library only warn', () => {
  const { errors, warnings, coverage } = validateHooks(fixtureHooks().slice(0, 2), taxonomy)
  assert.deepEqual(errors, [])
  const text = warnings.join('\n')
  assert.match(text, /only 2 hooks, the target is 300 or more/)
  assert.match(text, /personas with no hooks: p-sports/)
  assert.match(text, /persona x angle cells have no hooks/)
  assert.match(text, /persona x format cells have no hooks/)
  assert.ok(coverage.emptyCells.angles.includes('p-sports x a-speed'))
  assert.equal(coverage.perDim.personas.get('p-wedding'), 1)
})

test('something that is not a list is rejected', () => {
  assert.match(validateHooks({ hooks: [] }, taxonomy).errors.join('\n'), /must be a JSON array/)
})

test('the real data files pass the same check the CLI runs', () => {
  const result = validateHooks(readJson('src/data/hooks.json'), readJson('src/data/taxonomy.json'))
  assert.deepEqual(result.errors, [])
})

test('the CLI exits 0 on warnings, and non zero with --strict when there are warnings', () => {
  const script = path.join(root, 'scripts/validate-hooks.mjs')
  const normal = spawnSync(process.execPath, [script, '--quiet'], { encoding: 'utf8' })
  assert.equal(normal.status, 0, normal.stdout)
  assert.match(normal.stdout, /OK: 0 errors/)
  const hasWarnings = !/, 0 warnings/.test(normal.stdout)
  const strict = spawnSync(process.execPath, [script, '--strict', '--quiet'], { encoding: 'utf8' })
  assert.equal(strict.status, hasWarnings ? 1 : 0)
})
