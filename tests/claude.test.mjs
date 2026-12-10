import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  CLAUDE_MODEL,
  ClaudeError,
  buildGenerateRequest,
  buildHookSchema,
  buildSharpenRequest,
  buildSystemPrompt,
  checkQuotations,
  claimsCustomerSpeech,
  describeSharpened,
  extractJson,
  generateHooks,
  isFallbackRejection,
  pickAnchors,
  requestClaude,
  serverMessage,
  sharpenWithClaude,
  validateAiHooks,
  validateSharpened,
  verbatimSlice,
  waitLimitMs,
} from '../src/lib/claude.js'
import { emptyFilters } from '../src/lib/taxonomy.js'
import { hasDash } from '../src/lib/text.js'
import { findDuplicatePairs, isDuplicate } from '../src/lib/dedupe.js'
import { mulberry32 } from '../src/lib/generator.js'
import { fixtureTaxonomy, fixtureHooks, realTaxonomy } from './helpers.mjs'

const KEY = 'sk-ant-test-0000000000000000000000'

function aiHook(text, overrides = {}) {
  return { text, personas: ['p-wedding'], angle: 'a-speed', painPoint: 'pp-setup', format: 'f-question', tone: 't-bold', product: '', needsProof: false, ...overrides }
}

const IDEAS = [
  'Your softbox should not need a second shooter',
  'Shape the light before the cake gets cut',
  'Stop taping gels to a flash you paid real money for',
  'The reception will not wait for your speedring',
  'Magnets beat velcro at every single wedding',
  'Tiny bag, big light, zero excuses',
]

function messageBody(payload, extra = {}) {
  return {
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    model: CLAUDE_MODEL,
    content: [{ type: 'text', text: typeof payload === 'string' ? payload : JSON.stringify(payload) }],
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 10 },
    ...extra,
  }
}

/** A fetch stand in that records every call and answers from a queue of handlers. */
function mockFetch(...handlers) {
  const calls = []
  const impl = async (url, init = {}) => {
    const headers = new Headers(init.headers)
    const call = { url: String(url), method: init.method, headers, body: init.body ? JSON.parse(init.body) : null }
    calls.push(call)
    const handler = handlers[Math.min(calls.length - 1, handlers.length - 1)]
    return handler(call)
  }
  impl.calls = calls
  return impl
}

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const ok = (payload, extra) => () => json(200, messageBody(payload, extra))
const apiError = (status, type) => () => json(status, { type: 'error', error: { type, message: `${type} from test` } })
const apiMessage = (status, type, message) => () => json(status, { type: 'error', error: { type, message } })
/** A fetch that never answers until its request is aborted, like a hung connection. */
function hangingFetch() {
  const calls = []
  const impl = (url, init = {}) => {
    calls.push({ url: String(url) })
    return new Promise((_, reject) => {
      const abort = () => reject(new DOMException('The operation was aborted.', 'AbortError'))
      if (init.signal?.aborted) abort()
      else init.signal?.addEventListener('abort', abort, { once: true })
    })
  }
  impl.calls = calls
  return impl
}

/* ───────────── prompts and schema ───────────── */

test('the system prompt carries the brand, the rules and every taxonomy id', () => {
  const taxonomy = realTaxonomy()
  const prompt = buildSystemPrompt(taxonomy)
  assert.match(prompt, /MagMod/)
  assert.match(prompt, /not finished ads/)
  assert.match(prompt, /under 12 words/i)
  assert.match(prompt, /Never invent statistics/)
  assert.match(prompt, /em dashes/)
  assert.match(prompt, /<never_claim>[\s\S]*lifetime warranty[\s\S]*<\/never_claim>/i, 'the never claim list from the research is a hard limit')
  assert.match(prompt, /most speedlights/)
  for (const key of ['personas', 'angles', 'painPoints', 'formats', 'tones']) {
    for (const entry of taxonomy[key]) assert.ok(prompt.includes(entry.id), `${key} id ${entry.id} is in the prompt`)
  }
  assert.equal(hasDash(prompt), false, 'the prompt itself follows the no dash rule')
})

test('the user prompt names the selected filters with labels and descriptions, plus 8 to 12 anchors', () => {
  const taxonomy = fixtureTaxonomy()
  const hooks = fixtureHooks()
  const filters = { ...emptyFilters(), personas: ['p-wedding'], painPoints: ['pp-harsh'] }
  const anchors = pickAnchors({ hooks, filters, rng: mulberry32(1) })
  assert.ok(anchors.length >= 8 && anchors.length <= 12, `got ${anchors.length} anchors`)
  const { user, system, schema } = buildGenerateRequest({ taxonomy, filters, count: 15, anchors })
  assert.match(user, /Write 15 new hook ideas/)
  assert.match(user, /p-wedding \(Wedding\)/)
  assert.match(user, /pp-harsh \(Flash looks harsh and flat\): Harsh light\./)
  assert.match(user, /Angle: any/)
  for (const anchor of anchors) assert.ok(user.includes(anchor.text))
  assert.ok(system.length > 200)
  assert.deepEqual(schema.properties.hooks.items.properties.painPoint.enum, ['pp-harsh'])
})

test('a selected pain point brings its emotion into the prompt, and its persona hints never filter', () => {
  const taxonomy = realTaxonomy()
  const pain = taxonomy.painPoints.find((p) => p.emotion) || taxonomy.painPoints[0]
  const filters = { ...emptyFilters(), painPoints: [pain.id] }
  const { user, schema } = buildGenerateRequest({ taxonomy, filters, count: 5, anchors: [] })
  assert.ok(user.includes(pain.id))
  if (pain.emotion) assert.ok(user.includes(pain.emotion), 'the feeling behind the pain point is in the prompt')
  // The "hits hardest" lists on a pain point are hints only: every persona and angle stays allowed.
  assert.equal(schema.properties.hooks.items.properties.personas.items.enum.length, taxonomy.personas.length)
  assert.equal(schema.properties.hooks.items.properties.angle.enum.length, taxonomy.angles.length)
  assert.equal(hasDash(user), false)
})

test('pickAnchors copes with a tiny library and with an empty one', () => {
  assert.deepEqual(pickAnchors({ hooks: [], filters: emptyFilters() }), [])
  const three = fixtureHooks().slice(0, 3)
  assert.equal(pickAnchors({ hooks: three, filters: emptyFilters() }).length, 3)
})

test('the response schema is strict and narrows enums to the selected filters', () => {
  const taxonomy = fixtureTaxonomy()
  const open = buildHookSchema(taxonomy, emptyFilters())
  const item = open.properties.hooks.items
  assert.equal(open.additionalProperties, false)
  assert.equal(item.additionalProperties, false)
  assert.deepEqual(item.required.sort(), ['angle', 'format', 'needsProof', 'painPoint', 'personas', 'product', 'text', 'tone'])
  assert.deepEqual(item.properties.tone.enum, ['t-bold', 't-witty', 't-empathetic'])
  const narrowed = buildHookSchema(taxonomy, { ...emptyFilters(), tones: ['t-witty', 'gone'], personas: ['p-sports'] })
  assert.deepEqual(narrowed.properties.hooks.items.properties.tone.enum, ['t-witty'])
  assert.deepEqual(narrowed.properties.hooks.items.properties.personas.items.enum, ['p-sports'])
  // Structured outputs reject length and range keywords, so the schema must not use them.
  assert.doesNotMatch(JSON.stringify(open), /minItems|maxItems|minLength|maxLength|minimum|maximum/)
})

/* ───────────── parsing and validation ───────────── */

test('extractJson reads plain JSON, fenced JSON and JSON wrapped in prose', () => {
  assert.deepEqual(extractJson('{"hooks":[]}'), { hooks: [] })
  assert.deepEqual(extractJson('```json\n{"hooks":[1]}\n```'), { hooks: [1] })
  assert.deepEqual(extractJson('Here you go:\n{"hooks":[2]}\nHope that helps.'), { hooks: [2] })
  assert.deepEqual(extractJson('[{"text":"a"}]'), [{ text: 'a' }])
  for (const bad of ['', 'no json here', '{"hooks": [', null]) {
    assert.throws(() => extractJson(bad), (e) => e instanceof ClaudeError && e.kind === 'bad-json')
  }
})

test('validateAiHooks keeps valid hooks and tags them as AI', () => {
  const taxonomy = fixtureTaxonomy()
  const { hooks, dropped, repaired } = validateAiHooks({ hooks: [aiHook(IDEAS[0], { product: 'magbox' })] }, { taxonomy, filters: emptyFilters() })
  assert.equal(dropped, 0)
  assert.equal(repaired, 0)
  assert.equal(hooks.length, 1)
  assert.equal(hooks[0].source, 'ai')
  assert.equal(hooks[0].product, 'MagBox', 'known product names are normalised')
  assert.equal(hooks[0].score, null)
})

test('validateAiHooks drops unknown ids when no filter can repair them', () => {
  const taxonomy = fixtureTaxonomy()
  const payload = {
    hooks: [
      aiHook(IDEAS[0], { angle: 'made-up-angle' }),
      aiHook(IDEAS[1], { personas: ['nobody'] }),
      aiHook(IDEAS[2], { tone: 42 }),
      aiHook(IDEAS[3]),
      'not an object',
      null,
      aiHook(''),
      aiHook('x'),
      aiHook(Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ')),
    ],
  }
  const { hooks, dropped } = validateAiHooks(payload, { taxonomy, filters: emptyFilters() })
  assert.deepEqual(hooks.map((h) => h.text), [IDEAS[3]])
  assert.equal(dropped, 8)
})

test('validateAiHooks repairs unknown ids from the selected filters', () => {
  const taxonomy = fixtureTaxonomy()
  const filters = { ...emptyFilters(), angles: ['a-value'], personas: ['p-newborn', 'p-sports'] }
  const payload = { hooks: [aiHook(IDEAS[0], { angle: 'made-up', personas: ['nobody'] }), aiHook(IDEAS[1], { angle: 'a-durability' })] }
  const { hooks, dropped, repaired } = validateAiHooks(payload, { taxonomy, filters })
  assert.equal(dropped, 0)
  assert.equal(repaired, 1)
  assert.equal(hooks[0].angle, 'a-value')
  assert.deepEqual(hooks[0].personas, ['p-newborn', 'p-sports'])
  assert.equal(hooks[1].angle, 'a-durability', 'a valid id is left alone even when it is outside the filter')
})

test('validateAiHooks accepts labels in place of ids, strips dashes and flags numbers', () => {
  const taxonomy = fixtureTaxonomy()
  const payload = [aiHook('Set up in 3 seconds — not 3 minutes', { format: 'Bold Claim', tone: 'WITTY', personas: 'p-wedding' })]
  const { hooks } = validateAiHooks(payload, { taxonomy, filters: emptyFilters() })
  assert.equal(hooks.length, 1)
  assert.equal(hooks[0].format, 'f-claim')
  assert.equal(hooks[0].tone, 't-witty')
  assert.deepEqual(hooks[0].personas, ['p-wedding'])
  assert.equal(hasDash(hooks[0].text), false)
  assert.equal(hooks[0].needsProof, true)
})

test('validateAiHooks rejects a payload with no list of hooks', () => {
  const taxonomy = fixtureTaxonomy()
  for (const bad of [{}, { hooks: 'nope' }, 'text', null, 7]) {
    assert.throws(() => validateAiHooks(bad, { taxonomy, filters: emptyFilters() }), (e) => e.kind === 'bad-json')
  }
})

/* ───────────── the request itself ───────────── */

test('requestClaude sends the right model, headers and body to api.anthropic.com', async () => {
  const fetchImpl = mockFetch(ok({ hooks: [] }))
  const schema = buildHookSchema(fixtureTaxonomy(), emptyFilters())
  const result = await requestClaude({ apiKey: `  ${KEY}  `, system: 'SYSTEM', user: 'USER', schema, fetchImpl, maxRetries: 0 })
  assert.deepEqual(result, { hooks: [] })
  assert.equal(fetchImpl.calls.length, 1)
  const call = fetchImpl.calls[0]
  const url = new URL(call.url)
  assert.equal(url.origin, 'https://api.anthropic.com')
  assert.equal(url.pathname, '/v1/messages')
  assert.equal(call.method.toUpperCase(), 'POST')
  // SDK 1.x sends the key as "Authorization: Bearer"; older versions used "x-api-key". Either way
  // the trimmed key must be sent exactly once, in an auth header.
  const sentKeys = [call.headers.get('x-api-key'), call.headers.get('authorization')?.replace(/^Bearer /, '')].filter(Boolean)
  assert.deepEqual(sentKeys, [KEY])
  assert.ok(call.headers.get('anthropic-version'))
  assert.equal(call.headers.get('anthropic-dangerous-direct-browser-access'), 'true')
  assert.match(call.headers.get('content-type'), /application\/json/)
  assert.ok(!call.url.includes(KEY), 'the key is never put in the URL')
  assert.equal(call.body.model, 'claude-sonnet-5-5')
  assert.equal(CLAUDE_MODEL, 'claude-sonnet-5-5')
  assert.equal(call.body.system, 'SYSTEM')
  assert.deepEqual(call.body.messages, [{ role: 'user', content: 'USER' }])
  assert.equal(call.body.output_config.format.type, 'json_schema')
  assert.deepEqual(call.body.output_config.format.schema, schema)
  assert.ok(call.body.max_tokens > 0)
  for (const banned of ['temperature', 'top_p', 'top_k']) assert.ok(!(banned in call.body), `${banned} is not sent`)
  assert.notEqual(call.body.thinking?.type, 'enabled')
  assert.equal(call.body.messages.at(-1).role, 'user', 'no assistant prefill')
})

test('requestClaude retries once without the optional beta only when the 400 is about the beta', async () => {
  const refusals = [
    'Unexpected value(s) `server-side-fallback-2026-07-01` for the `anthropic-beta` header.',
    'fallbacks: Extra inputs are not permitted',
  ]
  for (const message of refusals) {
    const fetchImpl = mockFetch(apiMessage(400, 'invalid_request_error', message), ok({ hooks: [{ a: 1 }] }))
    const result = await requestClaude({ apiKey: KEY, system: 's', user: 'u', schema: {}, fetchImpl, maxRetries: 0 })
    assert.deepEqual(result, { hooks: [{ a: 1 }] })
    assert.equal(fetchImpl.calls.length, 2, message)
    assert.ok(fetchImpl.calls[0].headers.get('anthropic-beta'))
    assert.equal(fetchImpl.calls[1].headers.get('anthropic-beta'), null)
    assert.ok(!('fallbacks' in fetchImpl.calls[1].body))
    assert.equal(fetchImpl.calls[1].body.model, 'claude-sonnet-5-5')
  }
})

test('any other 400 is sent once and shows what Anthropic said, in plain words', async () => {
  const cases = [
    ['Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.', 'credit', /credit balance on this account is too low \(400\)/],
    ['prompt is too long: 250000 tokens > 200000 maximum', 'too-large', /too large for Claude \(400\)/],
    ['The model claude-sonnet-5-5 does not exist or you do not have access to it.', 'model-access', /cannot use the model claude-sonnet-5-5 \(400\)/],
    ['messages: at least one message is required', 'bad-request', /did not accept the request \(400\)/],
  ]
  for (const [message, kind, pattern] of cases) {
    const fetchImpl = mockFetch(apiMessage(400, 'invalid_request_error', message), ok({ hooks: [] }))
    await assert.rejects(
      requestClaude({ apiKey: KEY, system: 's', user: 'u', schema: {}, fetchImpl }),
      (e) => {
        assert.equal(e.kind, kind, message)
        assert.match(e.message, pattern)
        assert.ok(e.message.includes(`Anthropic said: "${message.replace(/"/g, "'")}"`), `the server's own sentence is shown: ${e.message}`)
        assert.equal(hasDash(e.message), false)
        return true
      },
    )
    assert.equal(fetchImpl.calls.length, 1, `${kind}: exactly one request`)
  }
})

test('isFallbackRejection and serverMessage read the error body, hide keys and keep it to one line', () => {
  const body = (message) => ({ error: { type: 'error', error: { type: 'invalid_request_error', message } } })
  assert.equal(isFallbackRejection(body('Unexpected value for the anthropic-beta header')), true)
  assert.equal(isFallbackRejection(body('fallbacks is not supported on this account')), true)
  assert.equal(isFallbackRejection(body('Your credit balance is too low')), false)
  assert.equal(isFallbackRejection(body('prompt is too long')), false)
  assert.equal(isFallbackRejection(null), false)
  const said = serverMessage(body(`Bad\n  key ${KEY} and sk-ant-api03-OTHERKEY000000000000 with an em dash \u2014 here "quoted"`), KEY)
  assert.ok(!said.includes(KEY) && !said.includes('sk-ant-'), said)
  assert.ok(!said.includes('\n'))
  assert.equal(hasDash(said), false)
  assert.ok(!said.includes('"'))
  assert.ok(serverMessage(body('x'.repeat(900))).length <= 243)
  assert.equal(serverMessage({ error: { error: { message: 42 } } }), '')
  assert.equal(serverMessage(undefined), '')
})

test('requestClaude makes one attempt: a 429 with a long retry-after is not slept on', async () => {
  const fetchImpl = mockFetch(
    () => new Response(JSON.stringify({ type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } }), { status: 429, headers: { 'content-type': 'application/json', 'retry-after': '20' } }),
    ok({ hooks: [] }),
  )
  const started = Date.now()
  await assert.rejects(requestClaude({ apiKey: KEY, system: 's', user: 'u', schema: {}, fetchImpl }), (e) => e.kind === 'rate-limit')
  assert.equal(fetchImpl.calls.length, 1)
  assert.ok(Date.now() - started < 2000, 'no retry sleep')
})

test('a cancel signal stops a hung request at once and reads as cancelled, not as an error', async () => {
  const fetchImpl = hangingFetch()
  const controller = new AbortController()
  const started = Date.now()
  const pending = requestClaude({ apiKey: KEY, system: 's', user: 'u', schema: {}, fetchImpl, signal: controller.signal })
  setTimeout(() => controller.abort(), 40)
  await assert.rejects(pending, (e) => e instanceof ClaudeError && e.kind === 'cancelled' && /You cancelled/.test(e.message))
  assert.ok(Date.now() - started < 2000)
  assert.equal(fetchImpl.calls.length, 1)

  // A signal that is already aborted sends nothing at all.
  const second = hangingFetch()
  await assert.rejects(requestClaude({ apiKey: KEY, system: 's', user: 'u', schema: {}, fetchImpl: second, signal: AbortSignal.abort() }), (e) => e.kind === 'cancelled')
  assert.equal(second.calls.length, 0)

  // Through generateHooks the library fills in and the notice is a plain note.
  const third = hangingFetch()
  const again = new AbortController()
  const run = generateHooks({ ...base(), source: 'ai', apiKey: KEY, fetchImpl: third, signal: again.signal })
  setTimeout(() => again.abort(), 40)
  const result = await run
  assert.equal(result.fellBack, true)
  assert.equal(result.errorKind, 'cancelled')
  assert.equal(result.notice.kind, 'info')
  assert.match(result.notice.text, /^You cancelled the request to Claude\. Showing hooks from the seed library instead\.$/)
  assert.equal(result.hooks.length, 5)
})

test('the total wait is capped: a hung request times out once, with no second attempt', async () => {
  const fetchImpl = hangingFetch()
  const started = Date.now()
  await assert.rejects(
    requestClaude({ apiKey: KEY, system: 's', user: 'u', schema: {}, fetchImpl, timeoutMs: 80 }),
    (e) => e.kind === 'timeout' && /took too long/.test(e.message),
  )
  assert.ok(Date.now() - started < 2000)
  assert.equal(fetchImpl.calls.length, 1, 'one attempt only')
  const result = await generateHooks({ ...base(), source: 'ai', apiKey: KEY, fetchImpl: hangingFetch(), timeoutMs: 60 })
  assert.equal(result.errorKind, 'timeout')
  assert.match(result.notice.text, /took too long[\s\S]*seed library/)
  // About a minute by default, a little longer for long lists, never several minutes.
  assert.equal(waitLimitMs(1), 46_000)
  assert.equal(waitLimitMs(10), 51_000)
  assert.equal(waitLimitMs(50), 75_000)
  assert.equal(waitLimitMs(5000), 75_000)
})

test('a key that cannot be a key is refused before anything is sent, with a message about the key', async () => {
  const nbsp = String.fromCodePoint(0x00a0)
  const bad = [`sk-ant-api03-caf${String.fromCodePoint(0x00e9)}-000000000000000000`, `sk-ant-${String.fromCodePoint(0x2022).repeat(8)}abcd`, `sk-ant-api03-${String.fromCodePoint(0x1f511)}-0000000000000000`]
  for (const apiKey of bad) {
    const fetchImpl = mockFetch(ok({ hooks: [] }))
    await assert.rejects(requestClaude({ apiKey, system: 's', user: 'u', schema: {}, fetchImpl }), (e) => {
      assert.equal(e.kind, 'bad-key')
      assert.match(e.message, /API key has characters/)
      assert.doesNotMatch(e.message, /internet|api\.anthropic\.com/)
      return true
    })
    assert.equal(fetchImpl.calls.length, 0)
    const result = await generateHooks({ ...base(), source: 'ai', apiKey, fetchImpl })
    assert.equal(result.errorKind, 'bad-key')
    assert.doesNotMatch(result.notice.text, /internet connection/)
  }
  // Paste damage that can be cleaned is cleaned: smart quotes, a non breaking space, a line break.
  const fetchImpl = mockFetch(ok({ hooks: [] }))
  await requestClaude({ apiKey: `${String.fromCodePoint(0x201c)}${KEY}${String.fromCodePoint(0x201d)}${nbsp}\n`, system: 's', user: 'u', schema: {}, fetchImpl })
  assert.equal(fetchImpl.calls[0].headers.get('authorization')?.replace(/^Bearer /, '') ?? fetchImpl.calls[0].headers.get('x-api-key'), KEY)
})

test('requestClaude turns every failure into a ClaudeError with a readable message', async () => {
  const cases = [
    [mockFetch(apiError(401, 'authentication_error')), 'auth', /API key/],
    [mockFetch(apiError(403, 'permission_error')), 'permission', /403/],
    [mockFetch(apiError(404, 'not_found_error')), 'not-found', /claude-sonnet-5-5/],
    [mockFetch(apiError(429, 'rate_limit_error')), 'rate-limit', /rate limited/],
    [mockFetch(apiError(400, 'invalid_request_error')), 'bad-request', /400/],
    [mockFetch(apiError(529, 'overloaded_error')), 'server', /trouble/],
    [mockFetch(apiError(402, 'billing_error')), 'billing', /billing/],
    [mockFetch(() => { throw new TypeError('Failed to fetch') }), 'network', /internet connection/],
    [mockFetch(ok('Sorry, I cannot produce JSON today.')), 'bad-json', /could not read/],
    [mockFetch(ok('{"hooks": [{"text": "cut off', { stop_reason: 'max_tokens' })), 'truncated', /fewer hooks/],
    [mockFetch(ok('', { stop_reason: 'refusal', content: [] })), 'refusal', /declined/],
  ]
  for (const [fetchImpl, kind, pattern] of cases) {
    await assert.rejects(
      requestClaude({ apiKey: KEY, system: 's', user: 'u', schema: {}, fetchImpl, maxRetries: 0 }),
      (e) => {
        assert.ok(e instanceof ClaudeError, `${kind}: is a ClaudeError`)
        assert.equal(e.kind, kind)
        assert.match(e.message, pattern)
        assert.ok(!e.message.includes(KEY), 'the key never appears in an error message')
        return true
      },
    )
  }
})

test('requestClaude refuses to run without a key and makes no network call', async () => {
  const fetchImpl = mockFetch(ok({ hooks: [] }))
  for (const apiKey of ['', '   ', null, undefined]) {
    await assert.rejects(requestClaude({ apiKey, system: 's', user: 'u', schema: {}, fetchImpl }), (e) => e.kind === 'no-key')
  }
  assert.equal(fetchImpl.calls.length, 0)
})

/* ───────────── generateHooks: the path the UI uses ───────────── */

const base = () => ({ hooks: fixtureHooks(), taxonomy: fixtureTaxonomy(), filters: emptyFilters(), count: 5, rng: mulberry32(7), maxRetries: 0 })

test('generateHooks with the library source never touches the network', async () => {
  const fetchImpl = mockFetch(ok({ hooks: [] }))
  const result = await generateHooks({ ...base(), source: 'library', apiKey: KEY, fetchImpl })
  assert.equal(result.usedSource, 'library')
  assert.equal(result.notice, null)
  assert.equal(result.hooks.length, 5)
  assert.equal(fetchImpl.calls.length, 0)
})

test('generateHooks with AI returns validated, tagged, deduped hooks', async () => {
  const library = fixtureHooks()
  const payload = {
    hooks: [
      ...IDEAS.slice(0, 4).map((t) => aiHook(t)),
      aiHook(library[0].text.toUpperCase()),
      aiHook(`${IDEAS[0]}!`),
      aiHook(IDEAS[4], { angle: 'nope' }),
    ],
  }
  const fetchImpl = mockFetch(ok(payload))
  const result = await generateHooks({ ...base(), hooks: library, count: 4, source: 'ai', apiKey: KEY, fetchImpl })
  assert.equal(result.usedSource, 'ai')
  assert.equal(result.hooks.length, 4)
  assert.ok(result.hooks.every((h) => h.source === 'ai' && h.id.startsWith('ai-')))
  assert.equal(new Set(result.hooks.map((h) => h.id)).size, 4)
  assert.equal(findDuplicatePairs(result.hooks).length, 0)
  assert.ok(result.hooks.every((h) => !isDuplicate(h.text, library[0].text)), 'a library line sent back by Claude is removed')
  assert.equal(result.duplicatesRemoved, 2)
  assert.match(result.notice.text, /1 idea was dropped/)
  const sent = fetchImpl.calls[0].body
  assert.match(sent.messages[0].content, /Write 4 new hook ideas/)
})

test('generateHooks dedupes AI hooks against the results already on screen', async () => {
  const fetchImpl = mockFetch(ok({ hooks: IDEAS.slice(0, 3).map((t) => aiHook(t)) }))
  const existing = [{ text: IDEAS[1] }]
  const result = await generateHooks({ ...base(), count: 3, source: 'ai', apiKey: KEY, fetchImpl, existing })
  const ai = result.hooks.filter((h) => h.source === 'ai')
  assert.deepEqual(ai.map((h) => h.text), [IDEAS[0], IDEAS[2]])
})

test('generateHooks tops up from the library when Claude comes up short', async () => {
  const fetchImpl = mockFetch(ok({ hooks: [aiHook(IDEAS[0]), aiHook(IDEAS[1])] }))
  const result = await generateHooks({ ...base(), count: 6, source: 'ai', apiKey: KEY, fetchImpl })
  assert.equal(result.usedSource, 'ai')
  assert.equal(result.hooks.length, 6)
  assert.equal(result.hooks.filter((h) => h.source === 'ai').length, 2)
  assert.equal(result.hooks.filter((h) => h.source === 'library').length, 4)
  assert.match(result.notice.text, /4 library hooks were added to reach 6/)
  assert.equal(result.notice.kind, 'info')
})

test('generateHooks falls back to the library with a clear message on every failure', async () => {
  const failures = [
    ['no key', '', mockFetch(ok({ hooks: [] })), 'no-key', /No Anthropic API key/],
    ['401', KEY, mockFetch(apiError(401, 'authentication_error')), 'auth', /rejected the API key/],
    ['429', KEY, mockFetch(apiError(429, 'rate_limit_error')), 'rate-limit', /rate limited/],
    ['network', KEY, mockFetch(() => { throw new TypeError('Failed to fetch') }), 'network', /Could not reach api\.anthropic\.com/],
    ['bad json', KEY, mockFetch(ok('<html>oops</html>')), 'bad-json', /could not read/],
    ['wrong shape', KEY, mockFetch(ok({ ideas: [] })), 'bad-json', /could not read/],
    ['nothing usable', KEY, mockFetch(ok({ hooks: [aiHook(IDEAS[0], { tone: 'nope' })] })), 'empty', /did not return any usable hooks/],
    ['refusal', KEY, mockFetch(ok('', { stop_reason: 'refusal', content: [] })), 'refusal', /declined/],
  ]
  for (const [name, apiKey, fetchImpl, kind, pattern] of failures) {
    const result = await generateHooks({ ...base(), source: 'ai', apiKey, fetchImpl })
    assert.equal(result.fellBack, true, name)
    assert.equal(result.usedSource, 'library', name)
    assert.equal(result.errorKind, kind, name)
    assert.equal(result.notice.kind, 'error', name)
    assert.match(result.notice.text, pattern, name)
    assert.match(result.notice.text, /Showing hooks from the seed library instead\.$/, name)
    assert.equal(result.hooks.length, 5, `${name}: the user still gets hooks`)
    assert.ok(result.hooks.every((h) => h.source === 'library'), name)
    assert.equal(hasDash(result.notice.text), false)
  }
})

test('generateHooks retries a 429 through the SDK only when a caller opts in', async () => {
  const fetchImpl = mockFetch(
    () => new Response(JSON.stringify({ type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } }), { status: 429, headers: { 'content-type': 'application/json', 'retry-after-ms': '1' } }),
    ok({ hooks: IDEAS.slice(0, 5).map((t) => aiHook(t)) }),
  )
  const result = await generateHooks({ ...base(), source: 'ai', apiKey: KEY, fetchImpl, maxRetries: 1 })
  assert.equal(result.usedSource, 'ai')
  assert.equal(fetchImpl.calls.length, 2)
})

/* ───────────── sharpening review hooks ───────────── */

const sharpenQuotes = () => {
  const theme = { id: 'concept:speed', label: 'Speed on set', angle: 'a-speed', painPoint: 'pp-setup' }
  return [
    { index: 0, text: 'I used to dread receptions with black ceilings.', theme, quote: { reviewId: 1, rating: 5, personas: ['p-wedding'], product: 'MagSphere' } },
    { index: 1, text: 'It snaps on in a second and never falls off.', theme, quote: { reviewId: 2, rating: 5, personas: [], product: 'MagGrip' } },
  ]
}

test('the sharpen prompt lists every quote with its index and the verbatim rule', () => {
  const { user, schema } = buildSharpenRequest({ taxonomy: fixtureTaxonomy(), quotes: sharpenQuotes(), count: 6 })
  assert.match(user, /\[0\] \(Speed on set\) I used to dread receptions with black ceilings\./)
  assert.match(user, /\[1\] \(Speed on set\) It snaps on in a second/)
  assert.match(user, /copied exactly/)
  assert.deepEqual(schema.properties.hooks.items.required, ['text', 'quoteIndex', 'format', 'tone', 'needsProof'])
})

test('validateSharpened ties each hook to its quote and drops a made up quotation', () => {
  const quotes = sharpenQuotes()
  const payload = {
    hooks: [
      { text: 'Black ceilings? "I used to dread receptions"', quoteIndex: 0, format: 'f-question', tone: 't-bold', needsProof: false },
      { text: 'Customers say "this changed my whole career"', quoteIndex: 1, format: 'f-claim', tone: 't-bold', needsProof: false },
      { text: 'Dread the reception no more', quoteIndex: '0', format: 'nope', tone: 'Witty', needsProof: false },
      { text: 'Points at nothing', quoteIndex: 9, format: 'f-claim', tone: 't-bold', needsProof: false },
      { text: '', quoteIndex: 0, format: 'f-claim', tone: 't-bold', needsProof: false },
    ],
  }
  const { hooks, dropped, repaired, fabricated } = validateSharpened(payload, { quotes, taxonomy: fixtureTaxonomy() })
  assert.equal(hooks.length, 2)
  assert.equal(dropped, 2)
  assert.equal(fabricated, 1, 'words the customer never wrote are dropped, not kept with the marks removed')
  assert.equal(repaired, 0)
  assert.ok(hooks.every((h) => !/changed my whole career/.test(h.text)))
  assert.equal(hooks[0].text, 'Black ceilings? "I used to dread receptions"')
  assert.equal(hooks[0].quote, quotes[0].text)
  assert.equal(hooks[0].needsProof, true, 'a quoted customer line needs the review behind it')
  assert.equal(hooks[1].format, '', 'an unknown format id is blanked, not invented')
  assert.equal(hooks[1].tone, 't-witty')
  for (const h of hooks) {
    assert.equal(h.source, 'review')
    assert.equal(h.ai, true)
    assert.equal(h.theme, 'Speed on set')
    assert.equal(h.angle, 'a-speed')
  }
})

const Q = { lsq: String.fromCodePoint(0x2018), rsq: String.fromCodePoint(0x2019), ldq: String.fromCodePoint(0x201c), rdq: String.fromCodePoint(0x201d), lg: String.fromCodePoint(0x00ab), rg: String.fromCodePoint(0x00bb) }

test('made up quotations are caught in every quotation style', () => {
  const quotes = [
    { index: 0, text: "I lost one in a dark reception hall and it's still the best light I own.", theme: { id: 't', label: 'Theme', angle: 'a-speed', painPoint: 'pp-setup' }, quote: { reviewId: 7, rating: 5, personas: [], product: '' } },
  ]
  const item = (text) => ({ text, quoteIndex: 0, format: 'f-claim', tone: 't-bold', needsProof: false })
  const fabricated = [
    "One buyer called it 'the best money I ever spent on light' and meant it.",
    `A customer told us ${Q.lg}it replaced my softbox forever${Q.rg} last week.`,
    `One owner wrote ${Q.ldq}it replaced my softbox${Q.rdq} and we believe it.`,
    `One owner wrote ${Q.lsq}it replaced my softbox${Q.rsq} and we believe it.`,
    'They said "LOST ONE IN A DARK" room and kept shooting.',
    'It starts "I lost one and never closes the quote.',
  ]
  const result = validateSharpened({ hooks: fabricated.map(item) }, { quotes, taxonomy: fixtureTaxonomy() })
  assert.deepEqual(result.hooks.map((h) => h.text), [])
  assert.equal(result.fabricated, fabricated.length)

  // Customer speech with no quotation at all: nothing verbatim backs it, so it goes too.
  const claimed = validateSharpened({ hooks: [item('Photographers say this thing saved my entire wedding season about it.')] }, { quotes, taxonomy: fixtureTaxonomy() })
  assert.equal(claimed.hooks.length, 0)
  assert.equal(claimed.unquoted, 1)

  // Real slices pass in every style, and an apostrophe inside a word is not a quotation mark.
  const real = [
    'Lost in the dark? "I lost one in a dark reception hall"',
    `One owner wrote ${Q.lsq}still the best light I own${Q.rsq} after losing one.`,
    `A buyer said ${Q.lg}it${Q.rsq}s still the best light I own${Q.rg} in a review.`,
    "Don't fear the dark hall. It's still your best light.",
  ]
  const kept = validateSharpened({ hooks: real.map(item) }, { quotes, taxonomy: fixtureTaxonomy() })
  assert.equal(kept.hooks.length, 4, JSON.stringify(kept))
  assert.equal(kept.fabricated, 0)
  assert.ok(kept.hooks[2].text.includes("it's still the best light I own"), 'the quotation is put back to the review\'s own characters')
  assert.equal(kept.repaired, 1)
  assert.equal(kept.hooks[3].needsProof, false)
  assert.equal(kept.hooks[0].needsProof, true)
})

test('checkQuotations, verbatimSlice and claimsCustomerSpeech hold the line on their own', () => {
  const review = 'It snaps on in a second and never falls off. Best $50 I spent.'
  assert.equal(verbatimSlice(review, 'snaps on in a second'), 'snaps on in a second')
  assert.equal(verbatimSlice(review, 'snaps  on in\ta second'), 'snaps on in a second')
  assert.equal(verbatimSlice(review, 'Snaps on in a second'), '', 'case must match')
  assert.equal(verbatimSlice(review, 'snaps on in a sec'), '', 'whole words only')
  assert.equal(verbatimSlice(review, 'snaps on in two seconds'), '')
  assert.equal(verbatimSlice(review, ''), '')
  assert.equal(verbatimSlice(review, '$50 I spent'), '$50 I spent', 'regex characters in the span are literal')
  const moved = checkQuotations('"It snaps on in a second." Enough said.', [review])
  assert.equal(moved.ok, true)
  assert.equal(moved.quoted, 1)
  assert.equal(moved.text, '"It snaps on in a second". Enough said.')
  assert.equal(moved.repaired, true)
  assert.equal(checkQuotations('"It snaps on" and "it flies off"', [review]).ok, false, 'one bad quotation spoils the hook')
  assert.equal(checkQuotations('No quotation here', [review]).quoted, 0)
  for (const line of ['Customers say it changed everything', 'One buyer called it magic', 'In their own words, pure relief', 'A real customer review in six words', 'According to our customers, yes']) {
    assert.equal(claimsCustomerSpeech(line), true, line)
  }
  for (const line of ['Say goodbye to velcro', 'Call time is in ten minutes', 'They will never see the flash', 'Stop taping gels to your flash']) {
    assert.equal(claimsCustomerSpeech(line), false, line)
  }
})

test('the sharpen summary counts what was added, left out and corrected, and why', async () => {
  const quotes = sharpenQuotes()
  const payload = {
    hooks: [
      { text: 'Black ceilings used to mean dread', quoteIndex: 0, format: 'f-claim', tone: 't-bold', needsProof: false },
      { text: 'Customers say "these words were never written by anyone"', quoteIndex: 1, format: 'f-claim', tone: 't-bold', needsProof: false },
      { text: 'Buyers say it is magic on a flash', quoteIndex: 1, format: 'f-claim', tone: 't-bold', needsProof: false },
      { text: 'Guaranteed unbreakable in any reception hall', quoteIndex: 0, format: 'f-claim', tone: 't-bold', needsProof: false },
      { text: 'Reception dread? "I used to dread receptions."', quoteIndex: 0, format: 'f-question', tone: 't-bold', needsProof: false },
      { text: 'Points at nothing', quoteIndex: 9, format: 'f-claim', tone: 't-bold', needsProof: false },
    ],
  }
  const fetchImpl = mockFetch(ok(payload))
  const result = await sharpenWithClaude({ apiKey: KEY, taxonomy: fixtureTaxonomy(), quotes, fetchImpl })
  assert.equal(result.hooks.length, 2)
  assert.equal(result.fabricated, 1)
  assert.equal(result.unquoted, 1)
  assert.equal(result.banned, 1)
  assert.equal(result.dropped, 1)
  assert.equal(result.repaired, 1)
  assert.match(result.summary, /^Claude added 2 sharpened hooks\. 4 more were left out: 1 put words in quotation marks that are not in the review, 1 said what customers say without quoting their exact words, 1 made a claim MagMod cannot support \(indestructible or unbreakable\), 1 had no matching quote or the wrong length\. 1 had a quotation corrected to match the review word for word\./)
  assert.equal(hasDash(result.summary), false)
  assert.equal(describeSharpened({ hooks: [{}], fabricated: 0, unquoted: 0, banned: 0, dropped: 0, repaired: 0, duplicatesRemoved: 0 }), 'Claude added 1 sharpened hook. Each one still shows the quote it came from.')

  // Nothing survives: the error says why.
  const none = mockFetch(ok({ hooks: [payload.hooks[1]] }))
  await assert.rejects(sharpenWithClaude({ apiKey: KEY, taxonomy: fixtureTaxonomy(), quotes, fetchImpl: none }), (e) => e.kind === 'empty' && /1 was left out: 1 put words in quotation marks that are not in the review/.test(e.message))

  // Cancel works for Sharpen too.
  const controller = new AbortController()
  const pending = sharpenWithClaude({ apiKey: KEY, taxonomy: fixtureTaxonomy(), quotes, fetchImpl: hangingFetch(), signal: controller.signal })
  setTimeout(() => controller.abort(), 30)
  await assert.rejects(pending, (e) => e.kind === 'cancelled')
})

/* ───────────── never claims, near matches and repeats in generated hooks ───────────── */

test('AI hooks that make a never claim are removed, counted and explained', async () => {
  const taxonomy = fixtureTaxonomy()
  const payload = { hooks: [aiHook('Fits every flash ever made, guaranteed unbreakable'), aiHook('Lifetime warranty on every magnet we sell'), aiHook(IDEAS[0]), aiHook('Fits most speedlights without a single strap')] }
  const checked = validateAiHooks(payload, { taxonomy, filters: emptyFilters() })
  assert.deepEqual(checked.hooks.map((h) => h.text), [IDEAS[0], 'Fits most speedlights without a single strap'])
  assert.equal(checked.banned, 2)
  assert.equal(checked.dropped, 0)
  assert.match(checked.bannedClaims, /fits every flash/)
  assert.match(checked.bannedClaims, /unbreakable/)
  assert.match(checked.bannedClaims, /lifetime warranty/)

  const result = await generateHooks({ ...base(), count: 4, source: 'ai', apiKey: KEY, fetchImpl: mockFetch(ok(payload)) })
  assert.equal(result.usedSource, 'ai')
  assert.equal(result.banned, 2)
  assert.ok(result.hooks.every((h) => !/unbreakable|warranty/i.test(h.text)))
  assert.match(result.notice.text, /2 ideas were removed for making a claim MagMod cannot support \(fits every flash, indestructible or unbreakable and lifetime warranty\)\./)

  // Only never claims came back: the fallback says so.
  const only = await generateHooks({ ...base(), source: 'ai', apiKey: KEY, fetchImpl: mockFetch(ok({ hooks: [payload.hooks[0]] })) })
  assert.equal(only.fellBack, true)
  assert.match(only.notice.text, /1 idea made a claim MagMod cannot support \(fits every flash and indestructible or unbreakable\)\. Showing hooks from the seed library instead\.$/)
})

test('AI hooks tagged outside the selected filters are marked as near matches, like library hooks', async () => {
  const taxonomy = fixtureTaxonomy()
  const filters = { ...emptyFilters(), personas: ['p-wedding'], tones: ['t-bold'] }
  const payload = {
    hooks: [
      aiHook(IDEAS[0], { personas: ['p-sports'], tone: 't-witty' }),
      aiHook(IDEAS[1]),
      aiHook(IDEAS[2], { tone: 't-empathetic' }),
      aiHook(IDEAS[3], { personas: ['p-sports', 'p-wedding'] }),
    ],
  }
  const checked = validateAiHooks(payload, { taxonomy, filters })
  assert.equal(checked.offFilter, 2)
  assert.deepEqual(checked.hooks.map((h) => h.text), [IDEAS[1], IDEAS[3], IDEAS[0], IDEAS[2]], 'exact matches come first')
  assert.equal(checked.hooks[0].nearMatch, undefined)
  assert.equal(checked.hooks[1].nearMatch, undefined, 'one matching persona is enough')
  assert.deepEqual(checked.hooks[2].nearMatch, { relaxed: ['personas', 'tones'] })
  assert.deepEqual(checked.hooks[3].nearMatch, { relaxed: ['tones'] })

  const result = await generateHooks({ ...base(), filters, count: 4, source: 'ai', apiKey: KEY, fetchImpl: mockFetch(ok(payload)) })
  assert.equal(result.aiNear, 2)
  assert.equal(result.exactUsed, 2)
  assert.equal(result.hooks.filter((h) => h.nearMatch).length, 2)
  assert.match(result.notice.text, /2 hooks are tagged outside your filters and marked as near matches\./)
  // A filter id that is not in the taxonomy is ignored, exactly as it is for library hooks.
  const stale = validateAiHooks({ hooks: [aiHook(IDEAS[0])] }, { taxonomy, filters: { ...emptyFilters(), tones: ['gone'] } })
  assert.equal(stale.offFilter, 0)
})

test('when every AI hook is a repeat, the notice says so', async () => {
  const library = fixtureHooks()
  const payload = { hooks: [aiHook(library[0].text), aiHook(`${library[1].text}!`), aiHook(IDEAS[0])] }
  const result = await generateHooks({ ...base(), hooks: library, source: 'ai', apiKey: KEY, fetchImpl: mockFetch(ok(payload)), existing: [{ text: IDEAS[0] }] })
  assert.equal(result.fellBack, true)
  assert.equal(result.errorKind, 'repeats')
  assert.match(result.notice.text, /only sent back hooks that are already on screen or in the seed library/)
  assert.doesNotMatch(result.notice.text, /did not return any usable hooks/)
  assert.equal(result.hooks.length, 5)
})

test('sharpenWithClaude returns AI review hooks and throws readable errors', async () => {
  const quotes = sharpenQuotes()
  const good = mockFetch(ok({ hooks: [{ text: 'Black ceilings used to mean dread', quoteIndex: 0, format: 'f-claim', tone: 't-bold', needsProof: false }] }))
  const result = await sharpenWithClaude({ apiKey: KEY, taxonomy: fixtureTaxonomy(), quotes, fetchImpl: good, maxRetries: 0 })
  assert.equal(result.hooks.length, 1)
  assert.ok(result.hooks[0].id.startsWith('review-ai-'))
  assert.equal(result.hooks[0].quote, quotes[0].text)
  assert.match(good.calls[0].body.messages[0].content, /real customer review quotes/)

  await assert.rejects(sharpenWithClaude({ apiKey: KEY, taxonomy: fixtureTaxonomy(), quotes: [], fetchImpl: good }), (e) => e.kind === 'empty')
  await assert.rejects(sharpenWithClaude({ apiKey: '', taxonomy: fixtureTaxonomy(), quotes, fetchImpl: good }), (e) => e.kind === 'no-key')
  const denied = mockFetch(apiError(401, 'authentication_error'))
  await assert.rejects(sharpenWithClaude({ apiKey: KEY, taxonomy: fixtureTaxonomy(), quotes, fetchImpl: denied, maxRetries: 0 }), (e) => e.kind === 'auth')
})
