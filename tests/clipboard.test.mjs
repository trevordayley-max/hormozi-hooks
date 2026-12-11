import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyText } from '../src/lib/clipboard.js'

/** Just enough of a browser for the clipboard fallback: one focused button and a body that counts its children. */
function fakeDom({ exec = () => true, select = () => {}, clipboard = null, secure = false } = {}) {
  const children = []
  const created = []
  const button = { tagName: 'BUTTON', focusCalls: 0, focus() { this.focusCalls += 1; doc.activeElement = this } }
  const doc = {
    activeElement: button,
    body: { appendChild: (el) => { children.push(el) } },
    createElement: () => {
      const area = {
        style: {},
        attrs: {},
        setAttribute(k, v) { this.attrs[k] = v },
        select() { doc.activeElement = this; select() },
        remove() { children.splice(children.indexOf(this), 1) },
      }
      created.push(area)
      return area
    },
    execCommand: (command) => exec(command),
  }
  return { doc, children, created, button, nav: { clipboard }, win: { isSecureContext: secure } }
}

async function withDom(dom, run) {
  const saved = { document: Object.getOwnPropertyDescriptor(globalThis, 'document'), navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator'), window: Object.getOwnPropertyDescriptor(globalThis, 'window') }
  Object.defineProperty(globalThis, 'document', { value: dom.doc, configurable: true, writable: true })
  Object.defineProperty(globalThis, 'navigator', { value: dom.nav, configurable: true, writable: true })
  Object.defineProperty(globalThis, 'window', { value: dom.win, configurable: true, writable: true })
  try {
    return await run()
  } finally {
    for (const [name, descriptor] of Object.entries(saved)) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else delete globalThis[name]
    }
  }
}

test('the fallback copies, removes its textarea and hands the focus back', async () => {
  const dom = fakeDom()
  const result = await withDom(dom, () => copyText('Magnets beat velcro'))
  assert.equal(result, true)
  assert.equal(dom.created.length, 1)
  assert.equal(dom.created[0].value, 'Magnets beat velcro')
  assert.equal(dom.children.length, 0, 'no textarea left in the page')
  assert.equal(dom.doc.activeElement, dom.button, 'focus is back on the button that was pressed')
  assert.equal(dom.button.focusCalls, 1)
})

test('the fallback cleans up when execCommand throws, when it returns false and when select throws', async () => {
  const cases = [
    fakeDom({ exec: () => { throw new Error('copy is not allowed') } }),
    fakeDom({ exec: () => false }),
    fakeDom({ select: () => { throw new Error('select failed') } }),
  ]
  for (const dom of cases) {
    const result = await withDom(dom, () => copyText('text'))
    assert.equal(result, false)
    assert.equal(dom.children.length, 0, 'the hidden textarea is always removed')
    assert.equal(dom.doc.activeElement, dom.button)
  }
})

test('a refused async clipboard falls through to the fallback, and a working one never builds a textarea', async () => {
  const refused = fakeDom({ secure: true, clipboard: { writeText: async () => { throw new DOMException('denied', 'NotAllowedError') } } })
  assert.equal(await withDom(refused, () => copyText('a')), true)
  assert.equal(refused.created.length, 1)
  assert.equal(refused.children.length, 0)

  let written = null
  const working = fakeDom({ secure: true, clipboard: { writeText: async (value) => { written = value } } })
  assert.equal(await withDom(working, () => copyText(42)), true)
  assert.equal(written, '42')
  assert.equal(working.created.length, 0)
})
