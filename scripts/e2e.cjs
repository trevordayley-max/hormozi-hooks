#!/usr/bin/env node
// End to end check: builds the app, serves the build with `vite preview` on a free port and drives
// every feature in Chromium at a desktop and a phone viewport.
//
//   npm run test:e2e
//   E2E_SCREENSHOT_DIR=/some/dir npm run test:e2e     (default: ./e2e-artifacts)
//   E2E_SKIP_BUILD=1 npm run test:e2e                  (reuse the existing dist folder)
//
// Needs Playwright with Chromium available to Node. Playwright is not a dependency of this project,
// so install it the way the Playwright documentation describes for your machine. Nothing here talks
// to the real Anthropic API: every call to api.anthropic.com is intercepted and answered with a
// canned response.

const assert = require('node:assert/strict')
const fs = require('node:fs')
const net = require('node:net')
const path = require('node:path')
const http = require('node:http')
const { spawn, spawnSync } = require('node:child_process')

const root = path.resolve(__dirname, '..')
const SCREEN_DIR = path.resolve(process.env.E2E_SCREENSHOT_DIR || path.join(root, 'e2e-artifacts'))
const FAKE_KEY = 'sk-ant-api03-e2e-fake-key-00000000000000000000'
const MODEL = 'claude-sonnet-5-5'

let chromium
try {
  ;({ chromium } = require('playwright'))
} catch {
  console.error('Playwright is not available to Node. It is not a dependency of this project.\nInstall Playwright with Chromium (see the Playwright documentation), then run this again.')
  process.exit(1)
}

const readJson = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'))
const taxonomy = readJson('src/data/taxonomy.json')
const seedHooks = readJson('src/data/hooks.json')
const sampleCsv = fs.readFileSync(path.join(root, 'public/samples/sample-reviews.csv'), 'utf8')
const squash = (text) => String(text).replace(/\s+/g, ' ').trim()
const sampleFlat = squash(sampleCsv.replace(/""/g, '"'))

/* ───────────── tiny test harness ───────────── */

const results = []
let current = ''
async function check(name, fn) {
  const label = `${current} | ${name}`
  const started = Date.now()
  try {
    await fn()
    results.push({ label, ok: true })
    console.log(`  ok    ${label} (${Date.now() - started} ms)`)
  } catch (error) {
    results.push({ label, ok: false, error })
    console.log(`  FAIL  ${label}\n        ${String(error && error.message).split('\n').join('\n        ')}`)
  }
}

async function poll(fn, { timeout = 8000, interval = 60, message = 'condition' } = {}) {
  const end = Date.now() + timeout
  let last
  while (Date.now() < end) {
    try {
      last = await fn()
      if (last) return last
    } catch (error) {
      last = error
    }
    await new Promise((resolve) => setTimeout(resolve, interval))
  }
  throw new Error(`Timed out waiting for ${message}${last instanceof Error ? `: ${last.message}` : ''}`)
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

function waitForServer(url, timeout = 20000) {
  return poll(
    () =>
      new Promise((resolve) => {
        const request = http.get(url, (response) => {
          response.resume()
          resolve(response.statusCode === 200)
        })
        request.on('error', () => resolve(false))
      }),
    { timeout, interval: 150, message: `the preview server at ${url}` },
  )
}

/* ───────────── canned Claude answers ───────────── */

const firstId = (key, offset = 0) => taxonomy[key][offset % taxonomy[key].length].id
const cannedHook = (text, overrides = {}) => ({
  text,
  personas: [firstId('personas')],
  angle: firstId('angles'),
  painPoint: firstId('painPoints'),
  format: firstId('formats'),
  tone: firstId('tones'),
  product: 'MagSphere',
  needsProof: false,
  ...overrides,
})
const CANNED_TEXTS = [
  'Canned idea alpha: magnets beat velcro before the toast even starts',
  'Canned idea bravo: your softbox should fit in a jacket pocket',
  'Canned idea charlie: gel the room, not the edit',
  'Canned idea delta: 3 seconds from bare flash to soft light',
]
const cannedGenerate = {
  hooks: [...CANNED_TEXTS.map((text, i) => cannedHook(text, { tone: firstId('tones', i) })), cannedHook('Canned idea with a tag that does not exist anywhere', { angle: 'not-a-real-angle-id' })],
}
const cannedSharpen = {
  hooks: [
    { text: 'Canned sharpened line built from the first quote', quoteIndex: 0, format: firstId('formats'), tone: firstId('tones'), needsProof: false },
    { text: 'Customers say "these words were never written by anyone"', quoteIndex: 1, format: firstId('formats', 1), tone: firstId('tones', 1), needsProof: false },
  ],
}
const messageJson = (payload) =>
  JSON.stringify({
    id: 'msg_e2e',
    type: 'message',
    role: 'assistant',
    model: MODEL,
    content: [{ type: 'text', text: JSON.stringify(payload) }],
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  })
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' }

/* ───────────── facts about the seed data, read from disk ───────────── */

const libraryCount = seedHooks.length
const labelOf = (key, id) => taxonomy[key].find((e) => e.id === id)?.label ?? id
const countWhere = (test) => seedHooks.filter(test).length

/** The persona, format and tone combination with the fewest exact matches, for the near match test. */
function rarestCombo() {
  let best = null
  for (const persona of taxonomy.personas) {
    for (const format of taxonomy.formats) {
      for (const tone of taxonomy.tones) {
        const exact = countWhere((h) => h.personas.includes(persona.id) && h.format === format.id && h.tone === tone.id)
        if (!best || exact < best.exact) best = { persona: persona.id, format: format.id, tone: tone.id, exact }
        if (exact === 0) return best
      }
    }
  }
  return best
}

function bigCsv(rows) {
  const { parseCsvTable, toCsv } = bigCsv.lib
  const table = parseCsvTable(sampleCsv)
  const textCol = table.headers.indexOf('Review')
  const source = table.rows.filter((row) => row[textCol])
  const out = [table.headers]
  for (let i = 0; i < rows; i++) {
    const row = source[i % source.length].slice()
    row[0] = `R-${i + 1}`
    row[textCol] = `${row[textCol]} Shoot number ${i + 1}.`
    out.push(row)
  }
  return toCsv(out, { guardFormulas: false })
}

/* ───────────── the run for one viewport ───────────── */

async function runViewport(browser, baseUrl, view) {
  current = view.name
  console.log(`\n${view.name} (${view.width} x ${view.height})`)
  const mobile = view.width < 881
  const context = await browser.newContext({
    viewport: { width: view.width, height: view.height },
    deviceScaleFactor: 1,
    hasTouch: mobile,
    isMobile: mobile,
    acceptDownloads: true,
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  const page = await context.newPage()
  const { parseCsv, stripBom } = await import(path.join(root, 'src/lib/csv.js'))
  const { EXPORT_COLUMNS } = await import(path.join(root, 'src/lib/exportHooks.js'))

  const consoleErrors = []
  let expectErrors = false
  page.on('console', (message) => {
    if (message.type() === 'error' && !expectErrors) consoleErrors.push(message.text())
  })
  page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`))

  const externalHosts = new Set()
  const origin = new URL(baseUrl).host
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.protocol.startsWith('http') && url.host !== origin) externalHosts.add(url.host)
  })

  // Every call to Anthropic is answered here. `ai.mode` picks the behaviour for the next calls.
  const ai = { mode: 'ok', calls: [] }
  await page.route('https://api.anthropic.com/**', async (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const body = request.postDataJSON()
    ai.calls.push({ url: request.url(), method: request.method(), headers: request.headers(), body })
    if (ai.mode === '401') {
      return route.fulfill({ status: 401, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }) })
    }
    if (ai.mode === 'offline') return route.abort('failed')
    const sharpen = JSON.stringify(body.messages).includes('real customer review quotes')
    // Like the real API under a strict schema, the canned answer only uses persona ids the request allows.
    const allowed = body.output_config?.format?.schema?.properties?.hooks?.items?.properties?.personas?.items?.enum
    const generated = { hooks: cannedGenerate.hooks.map((hook) => ({ ...hook, personas: allowed ? [allowed[0]] : hook.personas })) }
    return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: messageJson(sharpen ? cannedSharpen : generated) })
  })

  const shot = async (name, options = {}) => {
    fs.mkdirSync(SCREEN_DIR, { recursive: true })
    await page.waitForTimeout(450) // let entrance animations and smooth scrolling settle
    await page.screenshot({ path: path.join(SCREEN_DIR, `${view.name}-${name}.png`), ...options })
  }
  const panel = (id) => page.getByTestId(`panel-${id}`)
  const goTab = async (id) => {
    await page.getByTestId(`tab-${id}`).click()
    await panel(id).waitFor({ state: 'visible' })
  }
  const noOverflow = async (where) => {
    const { scroll, client } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }))
    assert.ok(scroll <= client, `${where}: page is ${scroll}px wide in a ${client}px viewport (horizontal overflow)`)
  }
  const cards = (scope) => scope.getByTestId('hook-card')
  const texts = (scope) => scope.getByTestId('hook-text').allTextContents()
  const waitCards = (scope, n, message) => poll(async () => (await cards(scope).count()) === n, { message: message || `${n} hook cards` })

  const openFilters = async (scope) => {
    const toggle = scope.getByTestId('filters-toggle')
    if (mobile && (await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
  }
  const pickFilter = async (scope, dim, id) => {
    await openFilters(scope)
    const groupToggle = scope.getByTestId(`filter-group-toggle-${dim}`)
    if ((await groupToggle.getAttribute('aria-expanded')) !== 'true') await groupToggle.click()
    await scope.getByTestId(`filter-${dim}-${id}`).click()
  }
  const clearFilters = async (scope) => {
    await openFilters(scope)
    const clear = scope.getByTestId('filters-clear')
    if (await clear.isEnabled()) await clear.click()
  }
  const setQuantity = async (n) => {
    await page.getByTestId('quantity-slider').fill(String(n))
    assert.equal(await page.getByTestId('quantity-value').textContent(), String(n))
  }
  const generate = async (expected) => {
    await page.getByTestId('generate-button').click()
    await poll(async () => (await page.getByTestId('generate-button').getAttribute('aria-busy')) !== 'true', { timeout: 15000, message: 'generation to finish' })
    if (expected !== undefined) await waitCards(panel('generate'), expected)
  }
  const download = async (button) => {
    const [file] = await Promise.all([page.waitForEvent('download'), button.click()])
    const saved = await file.path()
    const raw = fs.readFileSync(saved, 'utf8')
    return { name: file.suggestedFilename(), raw, rows: parseCsv(stripBom(raw)).rows }
  }
  const matchNumber = async () => Number(await panel('generate').getByTestId('match-count-number').textContent())

  /* ── first load ── */
  await check('the app loads with the new name and no leftovers from the old app', async () => {
    await page.goto(baseUrl)
    await panel('generate').waitFor({ state: 'visible' })
    assert.match(await page.title(), /MagMod Hook Lab/)
    const text = await page.locator('body').innerText()
    assert.doesNotMatch(text, /Hormozi|Hook Forge/i)
    assert.doesNotMatch(text, /[–—]/, 'no em or en dashes in the UI copy')
    await page.getByTestId('results-empty').waitFor()
    await noOverflow('first load')
    await shot('01-generate-empty')
  })

  /* ── generate ── */
  await check('generate draws the requested number of hooks from the library', async () => {
    assert.equal(await matchNumber(), libraryCount, 'with no filters every library hook matches')
    await setQuantity(7)
    await generate(Math.min(7, libraryCount))
    const drawn = await texts(panel('generate'))
    assert.equal(new Set(drawn).size, drawn.length, 'no repeats in a draw')
    for (const t of drawn) assert.ok(seedHooks.some((h) => h.text === t), `"${t}" comes from the seed library`)
    assert.equal(await panel('generate').locator('[data-testid="hook-card"][data-source="library"]').count(), drawn.length)
    assert.equal(await panel('generate').getByTestId('badge-ai').count(), 0)
  })

  await check('the quantity slider goes from 1 to 50', async () => {
    await setQuantity(1)
    await generate(1)
    await setQuantity(50)
    await generate(Math.min(50, libraryCount))
    if (libraryCount < 50) await page.getByTestId('short-note').waitFor()
    const slider = page.getByTestId('quantity-slider')
    assert.equal(await slider.getAttribute('min'), '1')
    assert.equal(await slider.getAttribute('max'), '50')
  })

  const persona = taxonomy.personas.map((p) => ({ id: p.id, n: countWhere((h) => h.personas.includes(p.id)) })).sort((a, b) => b.n - a.n)[0]
  await check('filters narrow the draw and the match count is live', async () => {
    await pickFilter(panel('generate'), 'personas', persona.id)
    await poll(async () => (await matchNumber()) === persona.n, { message: `match count ${persona.n} for persona ${persona.id}` })
    assert.equal(await panel('generate').getByTestId(`filter-personas-${persona.id}`).getAttribute('aria-pressed'), 'true')
    const want = Math.max(1, Math.min(5, persona.n))
    await setQuantity(want)
    await generate(want)
    const personaTags = await panel('generate').getByTestId('hook-tag-personas').allTextContents()
    assert.equal(personaTags.length, want)
    for (const tag of personaTags) assert.ok(tag.includes(labelOf('personas', persona.id)), `"${tag}" carries the selected persona`)
    assert.equal(await panel('generate').locator('[data-near-match="true"]').count(), 0)
    if (mobile) await shot('02-filters-open')
  })

  await check('clear all resets every filter', async () => {
    await clearFilters(panel('generate'))
    await poll(async () => (await matchNumber()) === libraryCount, { message: 'match count back to the full library' })
    assert.equal(await panel('generate').locator('.chip[aria-pressed="true"]').count(), 0)
    assert.ok(await panel('generate').getByTestId('filters-clear').isDisabled())
  })

  await check('near matches fill a thin result set and are clearly marked', async () => {
    const combo = rarestCombo()
    await pickFilter(panel('generate'), 'personas', combo.persona)
    await pickFilter(panel('generate'), 'formats', combo.format)
    await pickFilter(panel('generate'), 'tones', combo.tone)
    await poll(async () => (await matchNumber()) === combo.exact, { message: `match count ${combo.exact}` })
    const want = Math.min(libraryCount, Math.max(3, combo.exact + 2))
    const near = want - Math.min(combo.exact, want)
    assert.ok(near > 0, 'the seed library must leave room for at least one near match in this test')
    await setQuantity(want)
    await generate(want)
    assert.equal(await panel('generate').locator('[data-testid="hook-card"][data-near-match="true"]').count(), near)
    assert.equal(await panel('generate').getByTestId('badge-near-match').count(), near)
    assert.match(await panel('generate').getByTestId('badge-near-match').first().textContent(), /Near match/)
    await page.getByTestId('near-match-note').waitFor()
    // Exact matches always come before near matches.
    const flags = await cards(panel('generate')).evaluateAll((nodes) => nodes.map((n) => n.dataset.nearMatch))
    assert.deepEqual(flags, [...flags].sort(), 'exact matches are listed first')
    await noOverflow('near match results')
    await shot('03-near-match')
    await clearFilters(panel('generate'))
  })

  await check('regenerate gives a fresh draw and sorting by score works', async () => {
    const want = Math.max(1, Math.min(5, Math.floor(libraryCount / 2)))
    await setQuantity(want)
    await generate(want)
    const before = await texts(panel('generate'))
    await page.getByTestId('regenerate-button').click()
    await poll(async () => (await texts(panel('generate'))).join('|') !== before.join('|') || libraryCount < 2, { message: 'a different set after Regenerate' })
    const after = await texts(panel('generate'))
    assert.equal(after.length, want)
    if (libraryCount >= want * 2) assert.equal(after.filter((t) => before.includes(t)).length, 0, 'nothing from the previous draw is repeated while fresh hooks remain')
    await page.getByTestId('sort-select').selectOption('score')
    const scores = (await panel('generate').getByTestId('hook-score').allTextContents()).map((s) => Number(s.replace(/[^\d.]/g, '').replace(/10$/, '')))
    assert.deepEqual(scores, [...scores].sort((a, b) => b - a), 'scores run high to low')
    await page.getByTestId('sort-select').selectOption('default')
    await shot('04-generate-results')
  })

  await check('needs proof badges explain themselves', async () => {
    const flagged = countWhere((h) => h.needsProof)
    if (flagged === 0) return
    await goTab('library')
    await panel('library').getByTestId('show-more-button').waitFor({ timeout: 500 }).catch(() => {})
    const badge = panel('library').getByTestId('badge-needs-proof').first()
    if ((await badge.count()) === 0) return
    assert.match(await badge.getAttribute('title'), /real source/)
    assert.match(await badge.getAttribute('aria-label'), /Needs proof/)
    await goTab('generate')
  })

  /* ── favorites, copy, export ── */
  let favoriteTexts = []
  await check('favorites persist across a reload and show a count', async () => {
    const want = Math.min(4, libraryCount)
    await setQuantity(want)
    await generate(want)
    const stars = panel('generate').getByTestId('favorite-button')
    const picks = Math.min(2, want)
    for (let i = 0; i < picks; i++) await stars.nth(i).click()
    favoriteTexts = (await texts(panel('generate'))).slice(0, picks)
    assert.equal(await page.getByTestId('favorites-count').textContent(), String(picks))
    assert.equal(await stars.first().getAttribute('aria-pressed'), 'true')
    await poll(async () => /favorites/i.test(await page.getByTestId('status-live').textContent()), { message: 'the favorite announcement' })
    await page.reload()
    await panel('generate').waitFor({ state: 'visible' })
    assert.equal(await page.getByTestId('favorites-count').textContent(), String(picks))
    await goTab('favorites')
    await waitCards(panel('favorites'), picks)
    assert.deepEqual((await texts(panel('favorites'))).sort(), [...favoriteTexts].sort())
    await noOverflow('favorites')
    await shot('05-favorites')
  })

  await check('copy puts the exact hook on the clipboard, and copy all joins them', async () => {
    const first = (await texts(panel('favorites')))[0]
    await panel('favorites').getByTestId('copy-button').first().click()
    await poll(async () => (await page.evaluate(() => navigator.clipboard.readText())) === first, { message: 'the clipboard to hold the hook' })
    await page.getByTestId('toast').waitFor()
    await poll(async () => /Copied/.test(await page.getByTestId('status-live').textContent()), { message: 'the copy announcement' })
    assert.equal(await page.getByTestId('status-live').getAttribute('aria-live'), 'polite')
    await panel('favorites').getByTestId('copy-all-button').click()
    const all = await texts(panel('favorites'))
    await poll(async () => (await page.evaluate(() => navigator.clipboard.readText())) === all.join('\n'), { message: 'the clipboard to hold every favorite' })
  })

  await check('CSV export of favorites downloads a well formed file', async () => {
    const file = await download(panel('favorites').getByTestId('export-csv-button'))
    assert.match(file.name, /^magmod-hooks-favorites-\d{4}-\d{2}-\d{2}\.csv$/)
    assert.equal(file.raw.charCodeAt(0), 0xfeff, 'starts with a BOM so Excel reads UTF-8')
    assert.deepEqual(file.rows[0], EXPORT_COLUMNS)
    const shown = await texts(panel('favorites'))
    assert.deepEqual(file.rows.slice(1).map((r) => r[0].replace(/^'/, '')), shown)
    for (const row of file.rows.slice(1)) {
      assert.equal(row.length, EXPORT_COLUMNS.length)
      assert.equal(row[1], 'Library')
      const seed = seedHooks.find((h) => h.text === row[0].replace(/^'/, ''))
      assert.equal(row[3], labelOf('angles', seed.angle), 'the angle column holds the label')
      assert.equal(row[9], seed.needsProof ? 'yes' : 'no')
    }
  })

  await check('removing a favorite updates the list and the count', async () => {
    const before = await cards(panel('favorites')).count()
    await panel('favorites').getByTestId('favorite-button').first().click()
    await waitCards(panel('favorites'), before - 1)
    assert.equal(await page.getByTestId('favorites-count').textContent(), String(before - 1))
  })

  await check('CSV export of generated results matches what is on screen', async () => {
    await goTab('generate')
    const want = Math.min(6, libraryCount)
    await setQuantity(want)
    await generate(want)
    const file = await download(panel('generate').getByTestId('export-csv-button'))
    assert.match(file.name, /^magmod-hooks-results-/)
    assert.deepEqual(file.rows.slice(1).map((r) => r[0].replace(/^'/, '')), await texts(panel('generate')))
  })

  /* ── library ── */
  await check('the library lists, searches and filters the whole seed set', async () => {
    await goTab('library')
    const list = panel('library')
    assert.match(await list.getByTestId('library-count').textContent(), new RegExp(`^${libraryCount} of ${libraryCount}`))
    await waitCards(list, Math.min(40, libraryCount))
    if (libraryCount > 40) {
      await list.getByTestId('show-more-button').click()
      await waitCards(list, Math.min(80, libraryCount))
    }
    const word = seedHooks[0].text.split(/\s+/).map((w) => w.replace(/[^\p{L}]/gu, '')).sort((a, b) => b.length - a.length)[0]
    await list.getByTestId('library-search').fill(word)
    await poll(async () => (await texts(list)).some((t) => t === seedHooks[0].text), { message: `search for "${word}" to find the first seed hook` })
    const found = Number((await list.getByTestId('library-count').textContent()).split(' ')[0])
    assert.ok(found >= 1 && found <= libraryCount)
    await list.getByTestId('library-search').fill('zzzqqqxxnomatch')
    await list.getByTestId('library-empty').waitFor()
    await list.getByTestId('library-search').fill('')
    const format = taxonomy.formats.map((f) => ({ id: f.id, n: countWhere((h) => h.format === f.id) })).sort((a, b) => b.n - a.n)[0]
    await pickFilter(list, 'formats', format.id)
    await poll(async () => (await list.getByTestId('library-count').textContent()).startsWith(`${format.n} of`), { message: `library count ${format.n} for format ${format.id}` })
    const tags = await list.getByTestId('hook-tag-formats').allTextContents()
    for (const tag of tags) assert.ok(tag.includes(labelOf('formats', format.id)))
    await list.getByTestId('library-sort').selectOption('az')
    const sorted = await texts(list)
    assert.deepEqual(sorted, [...sorted].sort((a, b) => a.localeCompare(b)))
    await clearFilters(list)
    await list.getByTestId('library-sort').selectOption('score')
    await noOverflow('library')
    await shot('06-library')
  })

  /* ── reviews ── */
  const reviews = panel('reviews')
  const reviewCards = () => reviews.getByTestId('review-hooks-list').getByTestId('hook-card')
  const selectedLabel = (testId) => reviews.getByTestId(testId).evaluate((select) => select.options[select.selectedIndex].textContent)
  const waitMined = () => poll(async () => (await reviews.getByTestId('themes-list').count()) === 1 && (await reviews.getByTestId('review-progress').count()) === 0, { timeout: 30000, message: 'review mining to finish' })
  let sampleHookCount = 0

  await check('sample reviews: columns are detected and themes, quotes and hooks appear', async () => {
    await goTab('reviews')
    await reviews.getByTestId('reviews-empty').waitFor()
    assert.match(await reviews.getByTestId('sample-note').textContent(), /synthetic/i)
    await shot('07-reviews-empty')
    await reviews.getByTestId('load-sample-button').click()
    await waitMined()
    assert.equal(await selectedLabel('text-column-select'), 'Review')
    assert.equal(await selectedLabel('rating-column-select'), 'Rating')
    assert.equal(await selectedLabel('product-column-select'), 'Product')
    assert.match(await reviews.getByTestId('review-summary').textContent(), /82 rows.*80 reviews used.*2 blank rows skipped/)
    assert.match(await reviews.getByTestId('sample-flag').textContent(), /synthetic/i)
    assert.ok((await reviews.getByTestId('column-preview').locator('li').count()) >= 1)
    assert.ok((await reviews.getByTestId('theme-card').count()) >= 6, 'at least six themes')
    assert.ok((await reviews.getByTestId('theme-quote').count()) >= 6, 'themes show their top quotes')
    assert.ok((await reviews.getByTestId('pain-points-list').locator('li').count()) >= 2)
    assert.ok((await reviews.getByTestId('phrases-list').locator('li').count()) >= 2)
    const counts = (await reviews.getByTestId('theme-count').allTextContents()).map((t) => Number.parseInt(t, 10))
    assert.ok(counts[0] >= counts[1] && counts[0] > 1, 'themes carry review counts, largest first')
    sampleHookCount = await reviewCards().count()
    assert.ok(sampleHookCount >= 10 && sampleHookCount <= 24, `expected 10 to 24 review hooks (quality beats count), got ${sampleHookCount}`)
    assert.match(await reviews.getByTestId('review-bar-note').textContent(), /graded under 7 out of 10/)
    await noOverflow('reviews with the sample loaded')
    await shot('08-reviews-full', { fullPage: true })
    await reviews.getByTestId('themes-list').scrollIntoViewIfNeeded()
    await shot('08-reviews-themes')
    await reviews.getByTestId('review-summary').scrollIntoViewIfNeeded()
    await shot('08-reviews-columns')
  })

  await check('every review hook shows its original quote, word for word, and its theme', async () => {
    const data = await reviewCards().evaluateAll((nodes) =>
      nodes.map((node) => ({
        text: node.querySelector('[data-testid="hook-text"]').textContent,
        quote: node.querySelector('[data-testid="original-quote"]')?.textContent ?? '',
        theme: node.querySelector('[data-testid="hook-theme"]')?.textContent ?? '',
        badge: (node.querySelector('[data-testid="badge-review"]')?.textContent ?? '').trim(),
        caption: node.querySelector('[data-testid="quote-caption"]')?.textContent ?? '',
        source: node.dataset.source,
      })),
    )
    assert.ok(data.length > 0)
    let quoted = 0
    let written = 0
    let themed = 0
    for (const item of data) {
      assert.equal(item.source, 'review')
      // Every review hook says what it is: the customer's own words, or a line written from the reviews.
      assert.match(item.badge, /^(Customer words|Written line)$/)
      assert.ok(item.quote.length > 10, `"${item.text}" shows the review behind it`)
      // A strong quote that fits no theme is still shown, so the theme may be blank.
      if (item.theme.length > 0) themed += 1
      assert.ok(sampleFlat.includes(squash(item.quote)), `the quote "${item.quote}" is in the uploaded file word for word`)
      const spans = [...item.text.matchAll(/"([^"]+)"/g)]
      for (const match of spans) {
        quoted += 1
        assert.ok(item.quote.includes(match[1]), `quoted words "${match[1]}" are an exact part of the original quote`)
      }
      if (item.badge === 'Customer words') {
        assert.equal(spans.length, 1, `"${item.text}" puts the customer's words in quotation marks`)
        assert.equal(item.caption, 'Original quote')
      } else {
        written += 1
        assert.equal(spans.length, 0, `"${item.text}" is a written line and wears no quotation marks`)
        assert.equal(item.caption, 'Review behind this line')
      }
      assert.doesNotMatch(item.text, /[–—]/)
    }
    assert.ok(quoted >= 3, 'several hooks quote the customer directly')
    assert.ok(quoted > written, 'customer words outnumber written lines')
    assert.ok(themed >= data.length / 2, 'most hooks carry a theme')
    assert.equal(new Set(data.map((item) => item.quote)).size, data.length, 'a review sentence sits under one hook only')
    await reviewCards().first().scrollIntoViewIfNeeded()
    await shot('09-review-hooks')
  })

  await check('the column choice can be overridden and the preview follows', async () => {
    const before = await reviews.getByTestId('column-preview').textContent()
    await reviews.getByTestId('text-column-select').selectOption({ label: 'Title' })
    await poll(async () => (await reviews.getByTestId('column-preview').textContent()) !== before, { message: 'the preview to change' })
    await waitMined()
    await reviews.getByTestId('text-column-select').selectOption({ label: 'Review' })
    await waitMined()
    await poll(async () => (await reviewCards().count()) === sampleHookCount, { message: 'the original hooks to come back' })
  })

  await check('review hooks can be favorited, copied and exported with quote and theme', async () => {
    const before = Number(await page.getByTestId('favorites-count').textContent())
    const first = reviewCards().first()
    const text = await first.getByTestId('hook-text').textContent()
    const quote = await first.getByTestId('original-quote').textContent()
    await first.getByTestId('favorite-button').click()
    assert.equal(await page.getByTestId('favorites-count').textContent(), String(before + 1))
    await first.getByTestId('copy-button').click()
    await poll(async () => (await page.evaluate(() => navigator.clipboard.readText())) === text, { message: 'the clipboard to hold the review hook' })
    const file = await download(reviews.getByTestId('export-csv-button'))
    assert.match(file.name, /^magmod-hooks-reviews-/)
    assert.equal(file.rows.length - 1, sampleHookCount)
    const quoteCol = EXPORT_COLUMNS.indexOf('original quote')
    const themeCol = EXPORT_COLUMNS.indexOf('theme')
    for (const row of file.rows.slice(1)) {
      assert.match(row[1], /^(Review sourced|Written from reviews)$/)
      assert.equal(row[1] === 'Review sourced', /"[^"]+"/.test(row[0]), 'the source column tells customer words from written lines')
      assert.ok(row[quoteCol].length > 10)
      assert.equal(typeof row[themeCol], 'string')
    }
    assert.equal(file.rows[1][quoteCol], quote)
    await goTab('favorites')
    const saved = panel('favorites').locator('[data-testid="hook-card"][data-source="review"]')
    assert.equal(await saved.count(), 1)
    assert.equal(await saved.getByTestId('original-quote').textContent(), quote)
    await saved.getByTestId('favorite-button').click()
    await goTab('reviews')
  })

  await check('sample XLSX gives the same result as the CSV', async () => {
    await reviews.getByTestId('review-reset').click()
    await reviews.getByTestId('reviews-empty').waitFor()
    await reviews.getByTestId('load-sample-xlsx-button').click()
    await waitMined()
    assert.match(await reviews.getByTestId('review-summary').textContent(), /82 rows.*sheet "Reviews".*80 reviews used/)
    assert.equal(await selectedLabel('text-column-select'), 'Review')
    await poll(async () => (await reviewCards().count()) === sampleHookCount, { message: 'the same number of hooks as the CSV sample' })
  })

  await check('odd header CSV (semicolons, no "review" header) works through the file picker', async () => {
    await reviews.getByTestId('review-file-input').setInputFiles(path.join(root, 'tests/fixtures/odd-header-reviews.csv'))
    await waitMined()
    assert.equal(await selectedLabel('text-column-select'), 'What did you think?')
    assert.equal(await selectedLabel('rating-column-select'), 'Stars')
    assert.match(await reviews.getByTestId('review-summary').textContent(), /odd-header|12 rows/)
    assert.equal(await reviews.getByTestId('sample-flag').count(), 0, 'an uploaded file is not labelled as the sample')
    assert.ok((await reviewCards().count()) >= 1)
    assert.ok((await reviewCards().first().getByTestId('original-quote').textContent()).length > 10)
  })

  await check('odd header XLSX works through drag and drop', async () => {
    const bytes = [...fs.readFileSync(path.join(root, 'tests/fixtures/odd-header-reviews.xlsx'))]
    const transfer = await page.evaluateHandle((data) => {
      const dt = new DataTransfer()
      dt.items.add(new File([new Uint8Array(data)], 'dropped-reviews.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
      return dt
    }, bytes)
    await reviews.getByTestId('review-dropzone').dispatchEvent('dragover', { dataTransfer: transfer })
    await reviews.getByTestId('review-dropzone').dispatchEvent('drop', { dataTransfer: transfer })
    await poll(async () => /dropped-reviews\.xlsx/.test(await reviews.locator('.panel-title').first().textContent()), { message: 'the dropped file to load' })
    await waitMined()
    assert.equal(await selectedLabel('text-column-select'), 'What did you think?')
    assert.ok((await reviewCards().count()) >= 1)
  })

  await check('unusable files get a clear error instead of a crash', async () => {
    const upload = (name, buffer) => reviews.getByTestId('review-file-input').setInputFiles({ name, mimeType: 'application/octet-stream', buffer })
    const errorText = () => reviews.getByTestId('review-error').textContent()
    await upload('numbers.csv', Buffer.from('id,qty,price\n1,2,3.50\n2,5,9.99\n3,1,4.25\n'))
    await poll(async () => /No column in this file looks like review text/.test(await errorText()), { message: 'the no text column error' })
    assert.equal(await reviews.getByTestId('themes-list').count(), 0)
    await upload('photo.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 13, 0, 0, 0, 0, 0, 0, 0, 0]))
    await poll(async () => /does not look like a CSV or XLSX/.test(await errorText()), { message: 'the wrong file type error' })
    await upload('empty.csv', Buffer.alloc(0))
    await poll(async () => /empty/i.test(await errorText()), { message: 'the empty file error' })
    await upload('fake.xlsx', Buffer.from('this is not a workbook'))
    await poll(async () => /not an Excel workbook/.test(await errorText()), { message: 'the fake workbook error' })
    await upload('headers-only.csv', Buffer.from('Review,Rating\n'))
    await poll(async () => /no data rows|no rows of data/i.test(await errorText()), { message: 'the header only error' })
    await upload('inventory.csv', Buffer.from(`sku,description\n${Array.from({ length: 30 }, (_, i) => `SKU-${i},"Silicone part number ${i} in matte black finish, ships in a recycled box of twelve units"`).join('\n')}\n`))
    await reviews.getByTestId('review-warning').waitFor({ timeout: 15000 })
    await noOverflow('review errors')
  })

  await check('6,000 reviews are mined without freezing the page', async () => {
    const started = Date.now()
    await reviews.getByTestId('review-file-input').setInputFiles({ name: 'big-export.csv', mimeType: 'text/csv', buffer: Buffer.from(bigCsv(6000)) })
    // The page must keep answering while the miner works through the file in chunks.
    let ticks = 0
    let slowest = 0
    while ((await reviews.getByTestId('themes-list').count()) === 0 || (await reviews.getByTestId('review-progress').count()) > 0) {
      const t = Date.now()
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())))
      slowest = Math.max(slowest, Date.now() - t)
      ticks += 1
      assert.ok(Date.now() - started < 60000, 'mining 6,000 reviews takes under a minute')
    }
    assert.match(await reviews.getByTestId('review-summary').textContent(), /6,000 rows.*6,000 reviews used/)
    assert.ok((await reviewCards().count()) >= 10)
    assert.ok(slowest < 2500, `the longest stall of the UI thread was ${slowest} ms`)
    console.log(`        6,000 reviews mined in ${Date.now() - started} ms, ${ticks} frames observed, longest stall ${slowest} ms`)
  })

  /* ── settings and AI ── */
  await check('without a key the AI source is off and the app says how to turn it on', async () => {
    await goTab('generate')
    assert.ok(await page.getByTestId('source-ai').isDisabled())
    await page.getByTestId('ai-hint').waitFor()
    await goTab('reviews')
    assert.ok(await reviews.getByTestId('sharpen-button').isDisabled())
    await goTab('settings')
    assert.match(await page.getByTestId('api-key-status').textContent(), /No key saved/)
    assert.equal(await page.getByTestId('remove-key-button').count(), 0)
    assert.match(await page.getByTestId('api-key-privacy').textContent(), /only in localStorage on this device.*only ever sent to api\.anthropic\.com/)
  })

  await check('the API key is saved, masked, and survives a reload', async () => {
    assert.equal(await page.getByTestId('api-key-input').getAttribute('type'), 'password')
    await page.getByTestId('api-key-input').fill(FAKE_KEY)
    await page.getByTestId('save-key-button').click()
    const masked = await page.getByTestId('masked-key').textContent()
    assert.ok(masked.length > 8 && !masked.includes(FAKE_KEY.slice(12, 30)), 'the key is masked')
    assert.equal(await page.getByTestId('api-key-input').inputValue(), '', 'the field is cleared after saving')
    assert.ok(!(await page.content()).includes(FAKE_KEY), 'the full key is nowhere in the page')
    const stored = await page.evaluate(() => Object.entries(localStorage).filter(([, v]) => v.includes('sk-ant-')))
    assert.deepEqual(stored, [['magmod-hook-lab:anthropic-api-key', FAKE_KEY]])
    assert.equal(await page.evaluate(() => document.cookie), '', 'nothing is written to cookies')
    assert.equal(await page.evaluate(() => sessionStorage.length), 0)
    await page.reload()
    await goTab('settings')
    assert.equal(await page.getByTestId('masked-key').textContent(), masked)
    await noOverflow('settings')
    await shot('10-settings')
  })

  await check('AI generation calls Claude with the right model and headers and badges the results', async () => {
    await goTab('generate')
    ai.mode = 'ok'
    ai.calls.length = 0
    assert.ok(await page.getByTestId('source-ai').isEnabled())
    await page.getByTestId('source-ai').click()
    assert.equal(await page.getByTestId('source-ai').isChecked(), true)
    await pickFilter(panel('generate'), 'personas', persona.id)
    await setQuantity(4)
    await generate(4)
    assert.equal(await panel('generate').locator('[data-testid="hook-card"][data-source="ai"]').count(), 4)
    assert.equal(await panel('generate').getByTestId('badge-ai').count(), 4)
    assert.deepEqual(await texts(panel('generate')), CANNED_TEXTS)
    assert.match(await page.getByTestId('generate-notice').textContent(), /1 idea was dropped/)
    assert.ok((await panel('generate').getByTestId('badge-needs-proof').count()) >= 1, 'a line with a number is flagged as needing proof')

    assert.ok(ai.calls.length >= 1)
    const call = ai.calls[0]
    const url = new URL(call.url)
    assert.equal(url.host, 'api.anthropic.com')
    assert.equal(url.pathname, '/v1/messages')
    assert.equal(call.method, 'POST')
    assert.equal(call.body.model, MODEL)
    const sentKey = call.headers['x-api-key'] || (call.headers.authorization || '').replace(/^Bearer /, '')
    assert.equal(sentKey, FAKE_KEY, 'the key travels in an auth header')
    assert.ok(!call.url.includes(FAKE_KEY))
    assert.ok(call.headers['anthropic-version'], 'anthropic-version header is set')
    assert.equal(call.headers['anthropic-dangerous-direct-browser-access'], 'true')
    assert.match(call.headers['content-type'], /application\/json/)
    assert.ok(call.body.max_tokens > 0)
    assert.equal(call.body.output_config.format.type, 'json_schema')
    assert.deepEqual(call.body.output_config.format.schema.properties.hooks.items.properties.personas.items.enum, [persona.id], 'the schema is narrowed to the selected persona')
    const prompt = `${JSON.stringify(call.body.system)}\n${JSON.stringify(call.body.messages)}`
    assert.match(prompt, /MagMod/)
    assert.match(prompt, /Write 4 new hook ideas/)
    assert.ok(prompt.includes(persona.id) && prompt.includes(labelOf('personas', persona.id)), 'the selected filter is in the prompt with its label')
    assert.match(prompt, /style_anchors/)
    assert.match(prompt, /em dashes/)
    await shot('11-ai-results')
  })

  await check('AI hooks can be exported and are labelled as AI', async () => {
    const file = await download(panel('generate').getByTestId('export-csv-button'))
    assert.deepEqual(file.rows.slice(1).map((r) => r[1]), ['AI', 'AI', 'AI', 'AI'])
    assert.equal(file.rows[1][EXPORT_COLUMNS.indexOf('persona')], labelOf('personas', persona.id))
  })

  await check('a rejected key (401) shows a clear message and falls back to the library', async () => {
    ai.mode = '401'
    ai.calls.length = 0
    expectErrors = true
    const want = Math.min(4, libraryCount)
    await setQuantity(want)
    await generate(want)
    const notice = await page.getByTestId('generate-notice').textContent()
    assert.match(notice, /rejected the API key \(401\)/)
    assert.match(notice, /Showing hooks from the seed library instead\./)
    assert.equal(await page.getByTestId('generate-notice').getAttribute('role'), 'alert')
    assert.equal(await panel('generate').locator('[data-testid="hook-card"][data-source="library"]').count(), want)
    assert.equal(await panel('generate').getByTestId('badge-ai').count(), 0)
    assert.equal(ai.calls.length, 1, 'a 401 is not retried')
    await noOverflow('AI error')
    await shot('12-ai-error')
  })

  await check('with no network the app says so and still returns library hooks', async () => {
    ai.mode = 'offline'
    const want = Math.min(4, libraryCount)
    await generate(want)
    assert.match(await page.getByTestId('generate-notice').textContent(), /Could not reach api\.anthropic\.com.*seed library instead/)
    assert.equal(await panel('generate').locator('[data-testid="hook-card"][data-source="library"]').count(), want)
    expectErrors = false
    await clearFilters(panel('generate'))
  })

  await check('Sharpen with Claude adds AI review hooks tied to real quotes', async () => {
    ai.mode = 'ok'
    ai.calls.length = 0
    await goTab('reviews')
    // The page was reloaded after saving the key, so the Reviews tab starts empty again.
    if ((await reviews.getByTestId('review-reset').count()) > 0) await reviews.getByTestId('review-reset').click()
    await reviews.getByTestId('load-sample-button').click()
    await waitMined()
    const sharpen = reviews.getByTestId('sharpen-button')
    assert.ok(await sharpen.isEnabled())
    await sharpen.click()
    await reviews.getByTestId('sharpen-notice').waitFor({ timeout: 15000 })
    // The second canned hook quotes words that are in no review, so it is dropped and the notice says so.
    assert.match(await reviews.getByTestId('sharpen-notice').textContent(), /1 sharpened hook\. 1 more was left out: 1 put words in quotation marks that are not in the review\./)
    const sharpened = reviews.locator('[data-testid="hook-card"]:has([data-testid="badge-ai"])')
    assert.equal(await sharpened.count(), 1)
    assert.equal(await sharpened.nth(0).getByTestId('hook-text').textContent(), cannedSharpen.hooks[0].text)
    assert.equal(await reviews.getByText('these words were never written by anyone').count(), 0, 'a hook that quotes words no customer wrote is dropped, not shown with the marks removed')
    for (let i = 0; i < 1; i++) {
      const quote = await sharpened.nth(i).getByTestId('original-quote').textContent()
      assert.ok(sampleFlat.includes(squash(quote)), 'the sharpened hook shows a real quote from the file')
      assert.match(await sharpened.nth(i).getByTestId('badge-review').textContent(), /Customer words|Written line/)
    }
    const call = ai.calls[0]
    assert.equal(call.body.model, MODEL)
    assert.match(JSON.stringify(call.body.messages), /\[0\] \(/)
    await sharpened.first().scrollIntoViewIfNeeded()
    await shot('13-sharpened')
  })

  await check('the key can be removed, and it is gone after a reload', async () => {
    await goTab('settings')
    await page.getByTestId('remove-key-button').click()
    assert.match(await page.getByTestId('api-key-status').textContent(), /No key saved/)
    assert.equal(await page.evaluate(() => localStorage.getItem('magmod-hook-lab:anthropic-api-key')), null)
    await page.reload()
    await goTab('settings')
    assert.match(await page.getByTestId('api-key-status').textContent(), /No key saved/)
    await goTab('generate')
    assert.ok(await page.getByTestId('source-ai').isDisabled())
    assert.equal(await page.getByTestId('source-library').isChecked(), true)
  })

  /* ── accessibility and layout ── */
  await check('tabs work from the keyboard and controls have names', async () => {
    await page.getByTestId('tab-generate').focus()
    await page.keyboard.press('ArrowRight')
    assert.equal(await page.getByTestId('tab-library').getAttribute('aria-selected'), 'true')
    assert.ok(await panel('library').isVisible())
    await page.keyboard.press('End')
    assert.equal(await page.getByTestId('tab-settings').getAttribute('aria-selected'), 'true')
    await page.keyboard.press('Home')
    assert.equal(await page.getByTestId('tab-generate').getAttribute('aria-selected'), 'true')
    // Generate from the keyboard alone.
    await setQuantity(Math.min(3, libraryCount))
    await page.getByTestId('generate-button').focus()
    await page.keyboard.press('Enter')
    // The button is marked busy in the same tick as the key press, so waiting for it to clear
    // means the new draw has replaced whatever cards were on screen before.
    await poll(async () => (await page.getByTestId('generate-button').getAttribute('aria-busy')) !== 'true', { timeout: 15000, message: 'keyboard generation to finish' })
    await poll(async () => /ready/i.test(await page.getByTestId('status-live').textContent()), { message: 'the ready announcement' })
    await waitCards(panel('generate'), Math.min(3, libraryCount))
    const star = panel('generate').getByTestId('favorite-button').first()
    const wasPressed = (await star.getAttribute('aria-pressed')) === 'true'
    await star.focus()
    await page.keyboard.press('Space')
    await poll(async () => (await star.getAttribute('aria-pressed')) === String(!wasPressed), { message: 'the star to toggle from the keyboard' })
    await page.keyboard.press('Space')
    await poll(async () => (await star.getAttribute('aria-pressed')) === String(wasPressed), { message: 'the star to toggle back' })
    const unnamed = await page.evaluate(() =>
      [...document.querySelectorAll('button, select, input, a[href]')]
        .filter((el) => !(el.getAttribute('aria-label') || el.textContent.trim() || el.labels?.length || el.getAttribute('title')))
        .map((el) => el.outerHTML.slice(0, 120)),
    )
    assert.deepEqual(unnamed, [], 'every control has an accessible name')
    const outline = await page.evaluate(() => {
      const button = document.querySelector('[data-testid="generate-button"]')
      button.focus()
      return button.matches(':focus-visible') ? getComputedStyle(button).boxShadow + getComputedStyle(button).outlineStyle : 'not-focus-visible'
    })
    assert.notEqual(outline, 'nonenone', 'the focused button has a visible focus style')
  })

  await check(mobile ? 'phone layout: no horizontal scroll on any tab, tap targets at least 44px' : 'desktop layout: no horizontal scroll on any tab', async () => {
    for (const id of ['generate', 'library', 'reviews', 'favorites', 'settings']) {
      await goTab(id)
      await noOverflow(`tab ${id}`)
      if (mobile && id === 'generate') await openFilters(panel('generate'))
      if (!mobile) continue
      const small = await panel(id).evaluate((node) => {
        const selector = 'button, select, input:not([type="file"]):not([type="checkbox"]), a[href], label.check, label.dropzone'
        return [...node.querySelectorAll(selector), ...document.querySelectorAll('[role="tab"]')]
          .filter((el) => el.offsetParent !== null)
          .map((el) => ({ el, box: el.getBoundingClientRect() }))
          .filter(({ box }) => box.height < 43.5 || box.width < 43.5)
          .map(({ el, box }) => `${el.dataset.testid || el.className || el.tagName} ${Math.round(box.width)}x${Math.round(box.height)}`)
      })
      assert.deepEqual([...new Set(small)], [], `tab ${id}: controls smaller than 44px`)
    }
    await goTab('generate')
  })

  await check('nothing was logged to the console as an error, and no third party was contacted', async () => {
    assert.deepEqual(consoleErrors, [])
    assert.deepEqual([...externalHosts], ['api.anthropic.com'], 'the only outside host ever requested is api.anthropic.com (intercepted in this test)')
  })

  await context.close()
}

/* ───────────── main ───────────── */

async function main() {
  bigCsv.lib = await import(path.join(root, 'src/lib/csv.js'))

  if (!process.env.E2E_SKIP_BUILD) {
    console.log('Building the app...')
    const build = spawnSync(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build'], { cwd: root, encoding: 'utf8' })
    if (build.status !== 0) {
      console.error(build.stdout, build.stderr)
      throw new Error('vite build failed')
    }
    const warnings = `${build.stdout}\n${build.stderr}`.split('\n').filter((line) => /warn/i.test(line))
    if (warnings.length) console.log(`Build warnings:\n${warnings.join('\n')}`)
  }

  const port = await freePort()
  const baseUrl = `http://127.0.0.1:${port}/`
  const server = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] })
  let serverLog = ''
  server.stdout.on('data', (chunk) => (serverLog += chunk))
  server.stderr.on('data', (chunk) => (serverLog += chunk))

  let browser
  try {
    await waitForServer(baseUrl)
    console.log(`Serving the production build at ${baseUrl}`)
    console.log(`Seed library: ${libraryCount} hooks. Screenshots: ${SCREEN_DIR}`)
    browser = await chromium.launch()
    await runViewport(browser, baseUrl, { name: 'desktop', width: 1280, height: 900 })
    await runViewport(browser, baseUrl, { name: 'mobile', width: 375, height: 812 })
  } catch (error) {
    results.push({ label: 'setup', ok: false, error })
    console.error(error)
    if (serverLog) console.error(`preview server output:\n${serverLog}`)
  } finally {
    if (browser) await browser.close()
    server.kill()
  }

  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length} of ${results.length} end to end checks passed.`)
  if (failed.length) {
    console.log(`Failed:\n${failed.map((f) => `  - ${f.label}`).join('\n')}`)
    process.exit(1)
  }
}

main()
