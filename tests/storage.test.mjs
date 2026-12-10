import { test } from 'node:test'
import assert from 'node:assert/strict'
import { STORAGE_KEYS, checkApiKey, cleanApiKey, createStore, describeStorageProblem } from '../src/lib/storage.js'
import { hasDash } from '../src/lib/text.js'

const cp = (...codes) => String.fromCodePoint(...codes)

/** A localStorage stand in whose failures can be switched on and off, like a real browser's. */
function backend({ quota = false, security = false, drop = false } = {}) {
  const data = new Map()
  const state = { quota, security, drop }
  return {
    data,
    state,
    getItem: (k) => {
      if (state.security) throw new DOMException('denied', 'SecurityError')
      return data.has(k) ? data.get(k) : null
    },
    setItem: (k, v) => {
      if (state.security) throw new DOMException('denied', 'SecurityError')
      if (state.quota) throw new DOMException('quota', 'QuotaExceededError')
      if (!state.drop) data.set(k, String(v))
    },
    removeItem: (k) => {
      if (state.security) throw new DOMException('denied', 'SecurityError')
      data.delete(k)
    },
  }
}

test('a working store says it is persistent and leaves no probe behind', () => {
  const b = backend()
  const store = createStore(b)
  assert.equal(store.status, 'ok')
  assert.equal(store.persistent, true)
  assert.equal(b.data.size, 0)
  assert.equal(store.setJson('k', [1]), true)
  assert.equal(store.isUnsaved('k'), false)
})

test('a full store is found at the start, says so, and never claims a save', () => {
  const b = backend({ quota: true })
  const store = createStore(b)
  assert.equal(store.status, 'full', 'known before the first real write')
  assert.equal(store.persistent, false)
  assert.equal(store.setJson(STORAGE_KEYS.favorites, [{ text: 'a' }]), false)
  assert.equal(store.isUnsaved(STORAGE_KEYS.favorites), true)
  assert.deepEqual(store.getJson(STORAGE_KEYS.favorites, []), [{ text: 'a' }], 'kept in memory for this tab')
  assert.equal(b.data.has(STORAGE_KEYS.favorites), false)
})

test('a quota error in the middle of a session flips the status, and a later good write flips it back', () => {
  const b = backend()
  const store = createStore(b)
  assert.equal(store.setJson('k', ['old']), true)
  b.state.quota = true
  assert.equal(store.setJson('k', ['new']), false)
  assert.equal(store.status, 'full')
  assert.deepEqual(store.getJson('k', []), ['new'], 'this tab reads its own unsaved value')
  assert.deepEqual(store.getStoredJson('k', []), ['old'], 'and can still see what the browser holds')
  b.state.quota = false
  assert.equal(store.setJson('k', ['newer']), true)
  assert.equal(store.status, 'ok')
  assert.equal(store.isUnsaved('k'), false)
  assert.deepEqual(store.getStoredJson('k', []), ['newer'])
})

test('blocked storage, missing storage and storage that drops writes all report blocked', () => {
  const denied = createStore(backend({ security: true }))
  assert.equal(denied.status, 'blocked')
  assert.equal(denied.setString('k', 'v'), false)
  assert.equal(denied.getString('k'), 'v')
  assert.deepEqual(denied.getStoredJson('k', 'none'), 'none')

  const none = createStore(null)
  assert.equal(none.status, 'blocked')
  assert.equal(none.setString('k', 'v'), false)
  assert.equal(none.getString('k'), 'v')

  const dropping = createStore(backend({ drop: true }))
  assert.equal(dropping.setString('k', 'v'), false, 'a write that does not read back is not a save')
  assert.equal(dropping.status, 'blocked')
  assert.equal(dropping.getString('k'), 'v')
})

test('remove clears the unsaved copy too', () => {
  const b = backend({ quota: true })
  const store = createStore(b)
  store.setString('k', 'v')
  store.remove('k')
  assert.equal(store.getString('k'), '')
  assert.equal(store.isUnsaved('k'), false)
})

test('the storage notice tells the truth in plain words', () => {
  assert.equal(describeStorageProblem('ok'), '')
  const full = describeStorageProblem('full')
  assert.match(full, /storage for this site is full/)
  assert.match(full, /not being saved/)
  assert.match(full, /gone when you reload/)
  const blocked = describeStorageProblem('blocked')
  assert.match(blocked, /blocking storage/)
  assert.match(blocked, /this tab only/)
  assert.match(blocked, /gone when you reload/)
  assert.equal(describeStorageProblem('anything else'), '')
  for (const text of [full, blocked]) {
    assert.equal(hasDash(text), false)
    assert.doesNotMatch(text, /!/)
  }
})

test('cleanApiKey removes what a paste adds: every kind of space and quotation mark', () => {
  const key = 'sk-ant-api03-abcDEF_123-xyz0000000000'
  const wrapped = [
    `  ${key}\n`,
    `\t${key}\r\n`,
    `${cp(0x201c)}${key}${cp(0x201d)}`,
    `${cp(0x2018)}${key}${cp(0x2019)}`,
    `"${key}"`,
    `'${key}'`,
    `${cp(0x00a0)}${key}${cp(0x00a0)}`,
    `${cp(0x200b)}${key}${cp(0xfeff)}`,
    `${key.slice(0, 10)} ${key.slice(10)}`,
    `${key.slice(0, 10)}\n${key.slice(10)}`,
    `${cp(0x00ab)}${key}${cp(0x00bb)}`,
  ]
  for (const value of wrapped) {
    assert.equal(cleanApiKey(value), key, JSON.stringify(value))
    assert.deepEqual(checkApiKey(value), { key, ok: true, problem: '', message: '' })
  }
  assert.equal(cleanApiKey(null), '')
})

test('checkApiKey refuses a key with characters no key contains, and says it is about the key', () => {
  for (const value of ['', '   ', null, undefined, `${cp(0x201c)}${cp(0x201d)}`]) {
    const checked = checkApiKey(value)
    assert.equal(checked.ok, false)
    assert.equal(checked.problem, 'empty')
  }
  const bad = [
    `sk-ant-api03-caf${cp(0x00e9)}-0000000000000000`,
    `sk-ant-${cp(0x2022).repeat(8)}abcd`,
    `sk-ant-api03-${cp(0x1f511)}-0000000000000000`,
    `sk-ant-api03-${cp(0x2014)}-0000000000000000`,
    `sk-ant-api03-${cp(0x07)}bell-0000000000000000`,
    `${cp(0x043a)}${cp(0x043b)}${cp(0x044e)}${cp(0x0447)}`,
  ]
  for (const value of bad) {
    const checked = checkApiKey(value)
    assert.equal(checked.ok, false, JSON.stringify(value))
    assert.equal(checked.problem, 'characters')
    assert.match(checked.message, /This key has characters an API key never contains/)
    assert.match(checked.message, /Copy it again from the Anthropic Console/)
    assert.doesNotMatch(checked.message, /internet|network|api\.anthropic\.com/i)
  }
  // Printable ASCII is accepted whatever the prefix: other providers and test keys are the user's call.
  assert.equal(checkApiKey('not-an-anthropic-key-but-plain-ascii').ok, true)
})
