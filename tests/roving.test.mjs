import { test } from 'node:test'
import assert from 'node:assert/strict'
import { focusIndexAfterRemoval, rovingIndex } from '../src/lib/roving.js'
import { NODE_RANGE, installCommand, nodeVersionOk } from '../scripts/node-version.mjs'
import { PINNED_DOS_DATE, pinZipDates } from '../scripts/zip-dates.mjs'
import { readBytes, readJson, read } from './helpers.mjs'

test('arrow keys move inside a chip group and wrap, Home and End jump to the ends', () => {
  assert.equal(rovingIndex('ArrowRight', 0, 4), 1)
  assert.equal(rovingIndex('ArrowDown', 1, 4), 2)
  assert.equal(rovingIndex('ArrowRight', 3, 4), 0)
  assert.equal(rovingIndex('ArrowLeft', 0, 4), 3)
  assert.equal(rovingIndex('ArrowUp', 2, 4), 1)
  assert.equal(rovingIndex('Home', 2, 4), 0)
  assert.equal(rovingIndex('End', 1, 4), 3)
  for (const key of ['Tab', 'Enter', ' ', 'a', 'Escape']) assert.equal(rovingIndex(key, 1, 4), null, key)
  assert.equal(rovingIndex('ArrowRight', 0, 0), null)
  assert.equal(rovingIndex('ArrowRight', 0, 1), 0)
  assert.equal(rovingIndex('ArrowRight', 99, 4), 0, 'an index past the end is treated as the last item')
  assert.equal(rovingIndex('ArrowLeft', undefined, 4), 3)
})

test('after a card is removed, focus goes to the card that took its place, the last card, or the heading', () => {
  assert.equal(focusIndexAfterRemoval(1, 4), 1)
  assert.equal(focusIndexAfterRemoval(4, 4), 3, 'the last card was removed: go to the new last card')
  assert.equal(focusIndexAfterRemoval(0, 1), 0)
  assert.equal(focusIndexAfterRemoval(0, 0), -1, 'nothing left: the caller focuses the list heading')
  assert.equal(focusIndexAfterRemoval(-1, 3), 0)
})

test('the Node range in package.json, the lockfile and the start script are one and the same', () => {
  assert.equal(readJson('package.json').engines.node, NODE_RANGE)
  const lock = readJson('package-lock.json')
  assert.equal(lock.packages[''].engines.node, NODE_RANGE)
  assert.equal(lock.name, readJson('package.json').name)
  assert.deepEqual(lock.packages[''].dependencies, readJson('package.json').dependencies)
  assert.deepEqual(lock.packages[''].devDependencies, readJson('package.json').devDependencies)
  // Vite sets the floor. If Vite moves it, this fails and the range needs another look.
  assert.equal(readJson('node_modules/vite/package.json').engines.node, NODE_RANGE)
  for (const version of ['20.19.0', '20.19.5', '20.20.1', '22.12.0', '22.23.5', '23.0.0', '24.1.0', 'v22.12.0']) assert.equal(nodeVersionOk(version), true, version)
  for (const version of ['18.20.0', '20.0.0', '20.18.9', '21.7.3', '22.0.0', '22.11.9', '19.9.0', '', 'garbage', null]) assert.equal(nodeVersionOk(version), false, String(version))
  assert.match(read('scripts/start.mjs'), /nodeVersionOk\(process\.versions\.node\)/)
  assert.equal(installCommand(true), 'ci')
  assert.equal(installCommand(false), 'install')
})

test('sample workbooks carry pinned file times, so building them again gives the same bytes', () => {
  for (const file of ['public/samples/sample-reviews.xlsx', 'tests/fixtures/odd-header-reviews.xlsx']) {
    const bytes = readBytes(file)
    assert.deepEqual(pinZipDates(bytes), bytes, `${file} is already pinned`)
  }
  // A hand made archive with one stored file and a different time gets rewritten in both headers.
  const name = new TextEncoder().encode('a.txt')
  const local = new Uint8Array(30 + name.length + 1)
  const lv = new DataView(local.buffer)
  lv.setUint32(0, 0x04034b50, true)
  lv.setUint16(10, 0x6000, true)
  lv.setUint16(12, 0x5a21, true)
  lv.setUint32(18, 1, true)
  lv.setUint32(22, 1, true)
  lv.setUint16(26, name.length, true)
  local.set(name, 30)
  local[30 + name.length] = 0x41
  const central = new Uint8Array(46 + name.length)
  const cv = new DataView(central.buffer)
  cv.setUint32(0, 0x02014b50, true)
  cv.setUint16(12, 0x6000, true)
  cv.setUint16(14, 0x5a21, true)
  cv.setUint16(28, name.length, true)
  cv.setUint32(42, 0, true)
  central.set(name, 46)
  const end = new Uint8Array(22)
  const ev = new DataView(end.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, 1, true)
  ev.setUint16(10, 1, true)
  ev.setUint32(12, central.length, true)
  ev.setUint32(16, local.length, true)
  const zip = new Uint8Array([...local, ...central, ...end])
  const pinned = pinZipDates(zip)
  const pv = new DataView(pinned.buffer)
  assert.equal(pv.getUint16(12, true), PINNED_DOS_DATE)
  assert.equal(pv.getUint16(10, true), 0)
  assert.equal(pv.getUint16(local.length + 14, true), PINNED_DOS_DATE)
  assert.equal(pv.getUint16(local.length + 12, true), 0)
  assert.equal(zip[12], 0x21, 'the input is not changed')
  assert.throws(() => pinZipDates(new Uint8Array([1, 2, 3])), /Not a zip archive/)
})
