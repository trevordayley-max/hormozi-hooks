import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  CLAUDE_MODEL,
  ClaudeError,
  buildGenerateRequest,
  buildHookSchema,
  buildSharpenRequest,
  buildSystemPrompt,
  extractJson,
  generateHooks,
  pickAnchors,
  requestClaude,
  sharpenWithClaude,
  validateAiHooks,
  validateSharpened,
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

test('requestClaude retries once without the optional beta when the API answers 400', async () => {
  const fetchImpl = mockFetch(apiError(400, 'invalid_request_error'), ok({ hooks: [{ a: 1 }] }))
  const result = await requestClaude({ apiKey: KEY, system: 's', user: 'u', schema: {}, fetchImpl, maxRetries: 0 })
  assert.deepEqual(result, { hooks: [{ a: 1 }] })
  assert.equal(fetchImpl.calls.length, 2)
  assert.ok(fetchImpl.calls[0].headers.get('anthropic-beta'))
  assert.equal(fetchImpl.calls[1].headers.get('anthropic-beta'), null)
  assert.ok(!('fallbacks' in fetchImpl.calls[1].body))
  assert.equal(fetchImpl.calls[1].body.model, 'claude-sonnet-5-5')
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

test('generateHooks retries a 429 through the SDK before giving up', async () => {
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

test('validateSharpened ties each hook to its quote and never lets a made up quotation through', () => {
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
  const { hooks, dropped, repaired } = validateSharpened(payload, { quotes, taxonomy: fixtureTaxonomy() })
  assert.equal(hooks.length, 3)
  assert.equal(dropped, 2)
  assert.equal(repaired, 1)
  assert.equal(hooks[0].text, 'Black ceilings? "I used to dread receptions"')
  assert.equal(hooks[0].quote, quotes[0].text)
  assert.equal(hooks[0].needsProof, true, 'a quoted customer line needs the review behind it')
  assert.equal(hooks[1].text, 'Customers say this changed my whole career', 'quote marks come off words the customer never wrote')
  assert.equal(hooks[1].quote, quotes[1].text)
  assert.equal(hooks[2].format, '', 'an unknown format id is blanked, not invented')
  assert.equal(hooks[2].tone, 't-witty')
  for (const h of hooks) {
    assert.equal(h.source, 'review')
    assert.equal(h.ai, true)
    assert.equal(h.theme, 'Speed on set')
    assert.equal(h.angle, 'a-speed')
  }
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
