// Claude integration: prompt building, the API call (official Anthropic SDK, loaded on demand),
// response validation and repair, and the automatic fallback to the offline library.
//
// The API key is only ever handed to the SDK client below, whose base URL is pinned to
// https://api.anthropic.com. It is never logged, never put in a URL and never sent anywhere else.

import { DIMENSIONS, failedDims, indexTaxonomy, labelFor, pruneFilters } from './taxonomy.js'
import { BRAND_CONTEXT, HOOK_RULES, NEVER_CLAIM, PRODUCTS, PRODUCT_NAMES } from './brandContext.js'
import { generateOffline, clampCount, sortHooks } from './generator.js'
import { dedupeHooks } from './dedupe.js'
import { stripDashes, wordCount, normalizeText, quotationSpans, hasStrayQuoteMark } from './text.js'
import { checkApiKey } from './storage.js'
import { findNeverClaims, describeNeverClaims } from './claims.js'

export const CLAUDE_MODEL = 'claude-sonnet-5-5'
export const ANTHROPIC_BASE_URL = 'https://api.anthropic.com'
// Opt in to server side refusal fallback: if a safety classifier declines a request, Anthropic
// retries it on the model it recommends instead of returning nothing.
export const FALLBACK_BETA = 'server-side-fallback-2026-07-01'
const MAX_TOKENS = 16000
const MAX_HOOK_WORDS = 30
// One attempt, and one total wait the user can live with. The SDK's own retries (which sleep for
// as long as a retry-after header asks) are off unless a caller opts in.
export const WAIT_LIMIT_MS = 60_000
const DEFAULT_RETRIES = 0

/**
 * How long to wait for Claude before giving up, by how many hooks were asked for. About a minute:
 * 46 seconds for one hook, 51 for ten, 75 for fifty. Longer lists take longer to write, and the
 * answer only arrives when all of it is done.
 */
export function waitLimitMs(count) {
  return Math.round(45 + 0.6 * clampCount(count)) * 1000
}

/* ────────────────────────────── errors ────────────────────────────── */

export class ClaudeError extends Error {
  constructor(kind, message, { status, cause } = {}) {
    super(message)
    this.name = 'ClaudeError'
    this.kind = kind
    this.status = status
    if (cause) this.cause = cause
  }
}

const ERROR_MESSAGES = {
  'no-key': 'No Anthropic API key is saved on this device. Add one in Settings to use Claude.',
  'bad-key': 'The saved API key has characters an API key never contains, so it was not sent. It was probably damaged when it was copied. Replace it in Settings.',
  auth: 'Anthropic rejected the API key (401). Check it or replace it in Settings.',
  permission: 'This API key is not allowed to use that model (403). Check the key and workspace in the Anthropic Console.',
  'not-found': `The model ${CLAUDE_MODEL} is not available to this API key (404).`,
  'model-access': `This API key cannot use the model ${CLAUDE_MODEL}. Check which models the key's workspace can use in the Anthropic Console.`,
  billing: 'Anthropic reported a billing problem on this account (402). Check your plan and credits.',
  credit: 'Anthropic says the credit balance on this account is too low. Add credits under Plans and Billing in the Anthropic Console, then try again.',
  'too-large': 'The request was too large for Claude. Ask for fewer hooks or select fewer filters.',
  'rate-limit': 'Claude is rate limited right now (429). Wait a minute and try again.',
  timeout: 'Claude took too long to answer. Try again, or ask for fewer hooks.',
  cancelled: 'You cancelled the request to Claude.',
  network: 'Could not reach api.anthropic.com. Check your internet connection.',
  server: 'Anthropic is having trouble right now. Try again shortly.',
  'bad-request': 'Anthropic did not accept the request (400).',
  'bad-json': 'Claude answered in a format the app could not read.',
  truncated: 'Claude ran out of room before finishing its answer. Ask for fewer hooks.',
  refusal: 'Claude declined this request.',
  empty: 'Claude did not return any usable hooks.',
  repeats: 'Claude only sent back hooks that are already on screen or in the seed library, so there was nothing new to show.',
  unknown: 'Something went wrong while talking to Claude.',
}

export function describeClaudeError(error) {
  if (error instanceof ClaudeError) return error.message
  return ERROR_MESSAGES.unknown
}

const timeoutMessage = (limitMs) => `Claude took too long to answer (over ${Math.round(limitMs / 1000)} seconds), so the request was stopped. Try again, or ask for fewer hooks.`

/** The message Anthropic sent with an error, made safe to show: one line, no key, no dashes, not too long. */
export function serverMessage(error, apiKey = '') {
  const body = error?.error
  const raw = body?.error?.message ?? body?.message ?? ''
  if (typeof raw !== 'string') return ''
  let text = raw.replace(/\s+/g, ' ').trim()
  if (apiKey) text = text.split(apiKey).join('[key hidden]')
  text = text.replace(/sk-ant-[A-Za-z0-9_-]+/g, '[key hidden]').replace(/["“”]/g, "'")
  text = stripDashes(text)
  return text.length > 240 ? `${text.slice(0, 240).trimEnd()}...` : text
}

const quoteServer = (message) => (message ? ` Anthropic said: "${message}"` : '')

/**
 * True when a 400 is about the optional refusal fallback itself: the beta header or the
 * `fallbacks` parameter. Only then is it worth sending the request again without them.
 */
export function isFallbackRejection(error) {
  const body = error?.error
  const text = `${body?.error?.message ?? ''} ${body?.message ?? ''} ${error?.message ?? ''}`
  return /anthropic-beta|server-side-fallback|\bbetas?\b|\bfallbacks?\b/i.test(text)
}

/** A 400 covers several things the user can fix. Say which one, in plain words, and keep Anthropic's own sentence. */
function explainBadRequest(error, apiKey) {
  const message = serverMessage(error, apiKey)
  const m = message.toLowerCase()
  const make = (kind, text) => new ClaudeError(kind, `${text}${quoteServer(message)}`, { status: 400, cause: error })
  if (/credit balance|billing|purchase credits|payment/.test(m)) return make('credit', ERROR_MESSAGES.credit.replace('too low.', 'too low (400).'))
  if (/prompt is too long|too many (?:input )?tokens|request (?:is )?too large|exceeds? (?:the )?(?:maximum|model|context)|context (?:window|length)|maximum context/.test(m)) {
    return make('too-large', ERROR_MESSAGES['too-large'].replace('for Claude.', 'for Claude (400).'))
  }
  if (/\bmodel\b/.test(m) && /not found|does not exist|not have access|no access|not available|not supported|not allowed|invalid model|unknown model|deprecated|retired/.test(m)) {
    return make('model-access', ERROR_MESSAGES['model-access'].replace(`${CLAUDE_MODEL}.`, `${CLAUDE_MODEL} (400).`))
  }
  return make('bad-request', ERROR_MESSAGES['bad-request'])
}

/** Map an SDK error to a ClaudeError using the typed error classes, most specific first. */
function toClaudeError(error, Anthropic, apiKey = '') {
  if (error instanceof ClaudeError) return error
  const make = (kind, status, text = ERROR_MESSAGES[kind]) => new ClaudeError(kind, text, { status, cause: error })
  if (error instanceof Anthropic.AuthenticationError) return make('auth', 401)
  if (error instanceof Anthropic.PermissionDeniedError) return make('permission', 403)
  if (error instanceof Anthropic.NotFoundError) return make('not-found', 404)
  if (error instanceof Anthropic.RateLimitError) return make('rate-limit', 429)
  if (error instanceof Anthropic.BadRequestError) return explainBadRequest(error, apiKey)
  if (error instanceof Anthropic.APIUserAbortError) return make('cancelled')
  if (error instanceof Anthropic.APIConnectionTimeoutError) return make('timeout')
  if (error instanceof Anthropic.APIConnectionError) return make('network')
  if (error instanceof Anthropic.APIError) {
    if (error.status === 402) return make('billing', 402)
    if (error.status === 413) return make('too-large', 413, `${ERROR_MESSAGES['too-large'].replace('for Claude.', 'for Claude (413).')}${quoteServer(serverMessage(error, apiKey))}`)
    if (typeof error.status === 'number' && error.status >= 500) return make('server', error.status)
    if (typeof error.status === 'number') return make('unknown', error.status, `Anthropic answered with an error (${error.status}).${quoteServer(serverMessage(error, apiKey))}`)
    return make('unknown', error.status)
  }
  if (error instanceof TypeError) {
    // A value that cannot go into a request header (a key with odd characters) fails before
    // anything is sent. That is a problem with the key, not with the network.
    if (/header|iso-8859-1|bytestring|code point/i.test(String(error.message))) return make('bad-key')
    // A failed fetch in the browser (offline, blocked, CORS) surfaces as a TypeError.
    return make('network')
  }
  return make('unknown')
}

/* ────────────────────────────── prompts ────────────────────────────── */

function describeEntry(entry) {
  const description = entry.description ? `: ${entry.description}` : ''
  return `- ${entry.id} (${entry.label})${description}`
}

/** The stable part of every prompt: who we are writing for, the rules, and the tag vocabulary. */
export function buildSystemPrompt(taxonomy) {
  const lists = DIMENSIONS.map((dim) => `${dim.key}:\n${(taxonomy[dim.key] || []).map(describeEntry).join('\n')}`).join('\n\n')
  return [
    'You write ad hook and headline ideas for MagMod. A hook is the single opening line of an ad or post: the thing that stops a photographer mid scroll. You are producing ideas for a marketer to pick from, not finished ads.',
    `<brand>\n${BRAND_CONTEXT}\n\nProducts you may mention by name when it helps:\n${PRODUCTS.map((p) => `- ${p.name}: ${p.note}`).join('\n')}\n</brand>`,
    `<rules>\n${HOOK_RULES.map((r) => `- ${r}`).join('\n')}\n</rules>`,
    `<never_claim>\nThese claims are false or cannot be supported. Do not make them, and do not imply them.\n${NEVER_CLAIM.map((r) => `- ${r}`).join('\n')}\n</never_claim>`,
    `<taxonomy>\nEvery hook is tagged with ids from these lists so it can be filtered later. Use only these ids, spelled exactly as shown.\n\n${lists}\n</taxonomy>`,
  ].join('\n\n')
}

function describeFilters(taxonomy, filters) {
  const index = indexTaxonomy(taxonomy)
  return DIMENSIONS.map((dim) => {
    const selected = filters?.[dim.key] || []
    if (selected.length === 0) return `${dim.label}: any. Spread the ideas across the whole ${dim.key} list.`
    const lines = selected.map((id) => {
      const entry = index[dim.key].get(id)
      const example = entry?.example ? ` Example of the shape: ${entry.example}` : ''
      // Pain points carry the feeling behind them. Their personas and angles lists are only
      // "hits hardest" hints, so they are passed along as hints and never used to filter.
      const emotion = typeof entry?.emotion === 'string' && entry.emotion ? ` The feeling: ${entry.emotion}.` : ''
      return `  - ${id} (${entry?.label ?? id})${entry?.description ? `: ${entry.description}` : ''}${emotion}${example}`
    })
    return `${dim.label}: only these\n${lines.join('\n')}`
  }).join('\n')
}

/** Choose 8 to 12 seed hooks that match the filters (nearest matches if needed) as style anchors. */
export function pickAnchors({ hooks, filters, rng = Math.random, min = 8, max = 12 }) {
  if (!hooks || hooks.length === 0) return []
  const drawn = generateOffline({ hooks, filters, count: Math.min(50, Math.max(max * 2, min)), rng }).hooks
  // Favour the highest graded lines, keeping exact matches ahead of near matches.
  const exact = sortHooks(drawn.filter((h) => !h.nearMatch), 'score')
  const near = sortHooks(drawn.filter((h) => h.nearMatch), 'score')
  return [...exact, ...near].slice(0, max)
}

function anchorLines(anchors, taxonomy) {
  const index = indexTaxonomy(taxonomy)
  return anchors
    .map((h, i) => `${i + 1}. ${h.text} [format: ${labelFor(index, 'formats', h.format)}; tone: ${labelFor(index, 'tones', h.tone)}]`)
    .join('\n')
}

export function buildGenerateRequest({ taxonomy, filters, count, anchors }) {
  const wanted = clampCount(count)
  const user = [
    `Write ${wanted} new hook ideas for MagMod.`,
    `<filters>\n${describeFilters(taxonomy, filters)}\n</filters>`,
    anchors.length
      ? `<style_anchors>\nThese lines from our library show the voice and the quality bar. Do not repeat them or lightly reword them. Write new ideas.\n${anchorLines(anchors, taxonomy)}\n</style_anchors>`
      : '',
    `Return JSON with a "hooks" array of exactly ${wanted} items. Each item has: text, personas (1 to 3 ids), angle, painPoint, format, tone (one id each), product (a product name from the brand notes, or an empty string), needsProof (true when the line contains a number or a customer style claim that needs a real source). Tag each hook with the ids that honestly describe it.`,
  ]
    .filter(Boolean)
    .join('\n\n')
  return { system: buildSystemPrompt(taxonomy), user, schema: buildHookSchema(taxonomy, filters) }
}

/** JSON schema for the generation response. A selected filter narrows the allowed ids for that field. */
export function buildHookSchema(taxonomy, filters) {
  const idsFor = (dimKey) => {
    const all = (taxonomy[dimKey] || []).map((e) => e.id)
    const selected = (filters?.[dimKey] || []).filter((id) => all.includes(id))
    return selected.length ? selected : all
  }
  return {
    type: 'object',
    additionalProperties: false,
    required: ['hooks'],
    properties: {
      hooks: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['text', 'personas', 'angle', 'painPoint', 'format', 'tone', 'product', 'needsProof'],
          properties: {
            text: { type: 'string' },
            personas: { type: 'array', items: { type: 'string', enum: idsFor('personas') } },
            angle: { type: 'string', enum: idsFor('angles') },
            painPoint: { type: 'string', enum: idsFor('painPoints') },
            format: { type: 'string', enum: idsFor('formats') },
            tone: { type: 'string', enum: idsFor('tones') },
            product: { type: 'string' },
            needsProof: { type: 'boolean' },
          },
        },
      },
    },
  }
}

export function buildSharpenRequest({ taxonomy, quotes, count }) {
  const wanted = Math.max(1, Math.min(40, count || quotes.length))
  const formatIds = (taxonomy.formats || []).map((e) => e.id)
  const toneIds = (taxonomy.tones || []).map((e) => e.id)
  const quoteLines = quotes.map((q) => `[${q.index}] (${q.theme.label}) ${q.text}`).join('\n')
  const user = [
    `Below are ${quotes.length} real customer review quotes, each with an index and the theme it belongs to. Turn them into ${wanted} sharp hook ideas.`,
    `<quotes>\n${quoteLines}\n</quotes>`,
    [
      'For each hook:',
      '- Base it on exactly one quote and return that quote\'s index as quoteIndex, so the marketer can see where it came from.',
      '- You may reword the idea in the brand voice, or lift a short phrase word for word. Anything you put inside quotation marks must be copied exactly from that quote. Never invent or alter words inside quotation marks.',
      '- Use plain double quotation marks for customer words, and no other kind of quotation mark anywhere in a hook.',
      '- If a hook says what customers, photographers or buyers say, call something or told someone, their exact words from the quote must follow in double quotation marks. Without an exact quotation, write the line in the brand voice and make no statement about what anyone said.',
      '- Use each quote at most twice, and vary the formats.',
      `Return JSON with a "hooks" array. Each item has: text, quoteIndex (integer), format, tone, needsProof (true when the hook quotes or paraphrases a customer claim that needs the real review behind it).`,
    ].join('\n'),
  ].join('\n\n')
  const schema = {
    type: 'object',
    additionalProperties: false,
    required: ['hooks'],
    properties: {
      hooks: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['text', 'quoteIndex', 'format', 'tone', 'needsProof'],
          properties: {
            text: { type: 'string' },
            quoteIndex: { type: 'integer' },
            format: { type: 'string', enum: formatIds },
            tone: { type: 'string', enum: toneIds },
            needsProof: { type: 'boolean' },
          },
        },
      },
    },
  }
  return { system: buildSystemPrompt(taxonomy), user, schema }
}

/* ────────────────────────────── the API call ────────────────────────────── */

/** Pull a JSON value out of model text. Handles plain JSON, fenced code blocks and stray prose. */
export function extractJson(text) {
  const raw = String(text ?? '').trim()
  if (!raw) throw new ClaudeError('bad-json', ERROR_MESSAGES['bad-json'])
  const candidates = [raw]
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fenced) candidates.push(fenced[1].trim())
  const firstObject = raw.indexOf('{')
  const lastObject = raw.lastIndexOf('}')
  if (firstObject !== -1 && lastObject > firstObject) candidates.push(raw.slice(firstObject, lastObject + 1))
  const firstArray = raw.indexOf('[')
  const lastArray = raw.lastIndexOf(']')
  if (firstArray !== -1 && lastArray > firstArray) candidates.push(raw.slice(firstArray, lastArray + 1))
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate)
    } catch {
      // try the next shape
    }
  }
  throw new ClaudeError('bad-json', ERROR_MESSAGES['bad-json'])
}

/**
 * Send one request to Claude and return the parsed JSON it answered with.
 * `fetchImpl` exists so tests can run without a network. Throws ClaudeError on every failure.
 *
 * - The key is checked before anything is sent. A key that cannot be a key never leaves the page.
 * - One attempt by default. `timeoutMs` is the total wait across everything this call does; when
 *   it runs out the request is aborted and a timeout error is thrown.
 * - `signal` lets the caller cancel. The request is aborted and a "cancelled" error is thrown.
 * - A second request is sent only when the first was refused because of the optional refusal
 *   fallback (the beta header or the `fallbacks` parameter). Every other 400 is final.
 */
export async function requestClaude({ apiKey, system, user, schema, fetchImpl, maxRetries = DEFAULT_RETRIES, signal, timeoutMs = WAIT_LIMIT_MS }) {
  const checked = checkApiKey(apiKey)
  if (checked.problem === 'empty') throw new ClaudeError('no-key', ERROR_MESSAGES['no-key'])
  if (!checked.ok) throw new ClaudeError('bad-key', ERROR_MESSAGES['bad-key'])
  const key = checked.key
  if (signal?.aborted) throw new ClaudeError('cancelled', ERROR_MESSAGES.cancelled)

  const limit = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : WAIT_LIMIT_MS

  // Loaded on demand so the SDK is not part of the first page load.
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  // Cancel pressed while the SDK was still loading: the abort event has already fired, so a
  // listener added below would never hear it.
  if (signal?.aborted) throw new ClaudeError('cancelled', ERROR_MESSAGES.cancelled)
  const client = new Anthropic({
    apiKey: key,
    baseURL: ANTHROPIC_BASE_URL,
    // This is a local, bring your own key tool: the key belongs to the person using the browser.
    dangerouslyAllowBrowser: true,
    maxRetries,
    timeout: limit,
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
  })

  const params = {
    model: CLAUDE_MODEL,
    max_tokens: MAX_TOKENS,
    system,
    messages: [{ role: 'user', content: user }],
    // Thinking is adaptive by default on this model. Medium effort suits short creative copy.
    output_config: { effort: 'medium', format: { type: 'json_schema', schema } },
  }

  // One stop switch for both reasons a request ends early: the user cancelled, or time ran out.
  const controller = new AbortController()
  let stopped = ''
  let rejectStop
  const stop = new Promise((_, reject) => {
    rejectStop = reject
  })
  stop.catch(() => {})
  const stopError = () => new ClaudeError(stopped, stopped === 'timeout' ? timeoutMessage(limit) : ERROR_MESSAGES.cancelled)
  const halt = (why) => {
    if (stopped) return
    stopped = why
    controller.abort()
    rejectStop(stopError())
  }
  const onCancel = () => halt('cancelled')
  if (signal) signal.addEventListener('abort', onCancel, { once: true })
  const timer = setTimeout(() => halt('timeout'), limit)
  // Racing against the stop switch means a cancel or a timeout returns at once, even when the
  // connection itself is slow to notice the abort.
  const send = (call) => Promise.race([call(), stop])

  let message
  try {
    try {
      message = await send(() => client.beta.messages.create({ ...params, betas: [FALLBACK_BETA], fallbacks: 'default' }, { signal: controller.signal }))
    } catch (error) {
      // Accounts without the refusal fallback beta get a 400 that names the beta header or the
      // fallbacks parameter. The feature is optional here, so that one case is sent once more
      // without it. Any other 400 (billing, size, model access) would only fail again.
      if (stopped || !(error instanceof Anthropic.BadRequestError) || !isFallbackRejection(error)) throw error
      message = await send(() => client.messages.create(params, { signal: controller.signal }))
    }
  } catch (error) {
    if (stopped) throw stopError()
    throw toClaudeError(error, Anthropic, key)
  } finally {
    clearTimeout(timer)
    if (signal) signal.removeEventListener('abort', onCancel)
  }

  if (message.stop_reason === 'refusal') throw new ClaudeError('refusal', ERROR_MESSAGES.refusal)
  const text = (message.content || [])
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('')
  try {
    return extractJson(text)
  } catch (error) {
    if (message.stop_reason === 'max_tokens') throw new ClaudeError('truncated', ERROR_MESSAGES.truncated)
    throw error
  }
}

/* ────────────────────────────── validation and repair ────────────────────────────── */

function resolveId(value, entries) {
  if (typeof value !== 'string') return ''
  const wanted = value.trim().toLowerCase()
  if (!wanted) return ''
  const direct = entries.find((e) => e.id.toLowerCase() === wanted)
  if (direct) return direct.id
  // Models sometimes answer with the label instead of the id.
  const byLabel = entries.find((e) => e.label.toLowerCase() === wanted || normalizeText(e.label) === normalizeText(wanted))
  return byLabel ? byLabel.id : ''
}

function cleanText(value) {
  if (typeof value !== 'string') return ''
  return stripDashes(value.replace(/\s+/g, ' ')).trim()
}

function cleanProduct(value) {
  if (typeof value !== 'string') return ''
  const v = value.trim()
  if (!v || v.length > 40) return ''
  const known = PRODUCT_NAMES.find((n) => n.toLowerCase() === v.toLowerCase())
  return known || v
}

function listFrom(payload) {
  if (Array.isArray(payload)) return payload
  if (payload && Array.isArray(payload.hooks)) return payload.hooks
  return null
}

/** Move near matches behind exact matches without changing the order inside either group. */
function exactFirst(hooks) {
  return [...hooks.filter((h) => !h.nearMatch), ...hooks.filter((h) => h.nearMatch)]
}

/**
 * Check every hook Claude returned.
 *
 * - Invalid ids are repaired from the selected filters when the user picked something for that
 *   dimension; otherwise the item is dropped. Nothing with an unknown id ever reaches the UI.
 * - A hook that makes a claim on the never claim list is removed and counted (`banned`).
 * - A hook whose valid tags fall outside the selected filters is kept, but marked as a near match
 *   exactly like a library hook would be (`offFilter` counts them).
 */
export function validateAiHooks(payload, { taxonomy, filters }) {
  const items = listFrom(payload)
  if (!items) throw new ClaudeError('bad-json', ERROR_MESSAGES['bad-json'])
  const active = pruneFilters(filters, taxonomy)
  const hooks = []
  const bannedClaims = []
  let dropped = 0
  let repaired = 0
  let banned = 0
  let offFilter = 0

  for (const item of items) {
    if (!item || typeof item !== 'object') {
      dropped += 1
      continue
    }
    const text = cleanText(item.text)
    if (!text || wordCount(text) < 2 || wordCount(text) > MAX_HOOK_WORDS) {
      dropped += 1
      continue
    }
    const hook = { text, source: 'ai', score: null }
    let valid = true
    let wasRepaired = false

    for (const dim of DIMENSIONS) {
      const entries = taxonomy[dim.key] || []
      const selected = active[dim.key]
      const raw = item[dim.hookField]
      if (dim.multi) {
        const given = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : []
        let ids = [...new Set(given.map((v) => resolveId(v, entries)).filter(Boolean))]
        if (ids.length !== given.length) wasRepaired = wasRepaired || ids.length > 0 || selected.length > 0
        if (ids.length === 0) ids = selected.slice(0, 3)
        if (ids.length === 0) {
          valid = false
          break
        }
        hook[dim.hookField] = ids.slice(0, 3)
      } else {
        let id = resolveId(raw, entries)
        if (!id && selected.length) {
          id = selected[0]
          wasRepaired = true
        }
        if (!id) {
          valid = false
          break
        }
        hook[dim.hookField] = id
      }
    }
    if (!valid) {
      dropped += 1
      continue
    }
    // The prompt forbids these claims. The prompt is not a guarantee, so the code checks too.
    const claims = findNeverClaims(text)
    if (claims.length > 0) {
      banned += 1
      bannedClaims.push(...claims)
      continue
    }
    hook.product = cleanProduct(item.product)
    // A number in a hook is a claim someone has to be able to back up.
    hook.needsProof = item.needsProof === true || /\d/.test(text)
    // Valid tags that the user did not ask for: show the hook, but never as an exact match.
    const failed = failedDims(hook, active)
    if (failed.length > 0) {
      hook.nearMatch = { relaxed: failed.map((d) => d.key) }
      offFilter += 1
    }
    if (wasRepaired) repaired += 1
    hooks.push(hook)
  }
  return { hooks: exactFirst(hooks), dropped, repaired, banned, bannedClaims: describeNeverClaims(bannedClaims), offFilter }
}

/* ───────────── quotations in sharpened review hooks ───────────── */

const WORD_CHAR = /[\p{L}\p{N}]/u
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Find `span` in `source` as a run of whole words and return the exact slice of the source, or ''.
 * Letters, digits, case and punctuation must match. Only the things a model changes without
 * meaning to are forgiven, and the slice returned is always the review's own text: the style of
 * an apostrophe or quotation mark, and the amount of white space between words.
 */
export function verbatimSlice(source, span) {
  const wanted = String(span ?? '').trim()
  const text = String(source ?? '')
  if (!wanted || !text) return ''
  const pattern = wanted
    .split(/\s+/)
    .map((token) =>
      escapeRegExp(token)
        .replace(/['‘’‚′`]/g, "['\\u2018\\u2019\\u201A\\u2032`]")
        .replace(/["“”„]/g, '["\\u201C\\u201D\\u201E]'),
    )
    .join('\\s+')
  let regex
  try {
    regex = new RegExp(pattern, 'gu')
  } catch {
    return ''
  }
  let match
  while ((match = regex.exec(text)) !== null) {
    const before = text[match.index - 1]
    const after = text[match.index + match[0].length]
    const startsClean = !(before && WORD_CHAR.test(before) && WORD_CHAR.test(match[0][0]))
    const endsClean = !(after && WORD_CHAR.test(after) && WORD_CHAR.test(match[0][match[0].length - 1]))
    if (startsClean && endsClean) return match[0]
    regex.lastIndex = match.index + 1
  }
  return ''
}

const SPEAKER = '(?:customers?|photographers?|buyers?|owners?|users?|shooters?|reviewers?|clients?|pros|people|folks|they|he|she|someone|somebody|everyone|everybody|(?:one|a|an|another|every|each|this|that|our|my)\\s+(?:\\w+\\s+)?(?:buyer|customer|photographer|owner|user|shooter|reviewer|client|pro|person|review))'
const SPEECH = '(?:say|says|said|saying|call|calls|called|calling|tell|tells|told|report|reports|reported|write|writes|wrote|rave|raves|raved|swear|swears|swore|admit|admits|admitted|claim|claims|claimed|describe|describes|described|put it|puts it|mention|mentions|mentioned|note|notes|noted|quote|quotes|quoted)'
const SPEAKER_NOUN = '(?:customers?|buyers?|owners?|users?|photographers?|shooters?|reviewers?|clients?|pros?)'
const SPEECH_CLAIM = [
  new RegExp(`\\b${SPEAKER}\\s+(?:\\w+\\s+){0,2}?${SPEECH}\\b`, 'i'),
  // The same thing the other way round: "..., says one bride's photographer."
  new RegExp(`\\b(?:says?|said|wrote|writes|raves?|raved|swears?|swore|admits?|admitted|reports?|reported|told us|tells us)\\s+(?:[\\w']+\\s+){0,4}?${SPEAKER_NOUN}\\b`, 'i'),
  new RegExp(`\\b(?:reviews?|testimonials?)\\s+(?:\\w+\\s+){0,2}?${SPEECH}\\b`, 'i'),
  // "Her words:", "a customer's own words", "real words".
  /\b(?:her|his|their|my|our|[\w]+'s)\s+(?:own\s+|exact\s+|actual\s+|real\s+)?words\b/i,
  /\b(?:real|actual|exact|direct|own|unedited|honest)\s+words\b/i,
  /\baccording to\b/i,
  /\b(?:real|actual|verified|paying|happy|satisfied|longtime|five star|5 star)\s+(?:customers?|buyers?|owners?|users?|reviewers?)\b/i,
  // Words that announce a quotation or a review.
  /\b(?:testimonials?|verbatim|word for word|unprompted|overheard|direct quote|and i quote|quote unquote|quote of the|star reviews?|review of the (?:day|week|month|year))\b/i,
  /\b(?:from|in|per|via)\s+(?:a|an|one|our|the|real|actual|recent)\s+(?:[\w-]+\s+){0,2}?reviews?\b/i,
  /\b(?:customer|buyer|owner|user|client)\s+(?:reviews?|feedback|quotes?|verdicts?|stor(?:y|ies)|comments?)\b/i,
  // A label and a colon in front of the line: "Verdict: ...", "Review: ...".
  /(?:^|[.!?]\s+)[^.!?:]{0,50}\b(?:words|verdicts?|reviews?|feedback|quotes?|reactions?|confessions?|comments?)\s*:/i,
  /\bin (?:their|his|her|a customer's|one customer's|one buyer's|a buyer's|an owner's|one owner's) (?:own )?words\b/i,
  /\b(?:according to|as told by|quoting|straight from|word for word from)\s+(?:a |an |one |our |real )?(?:customers?|buyers?|owners?|photographers?|reviewers?|reviews?|users?|shooters?)\b/i,
  /\b(?:real|actual|verified)\s+(?:customer\s+|buyer\s+|owner\s+)?(?:quote|review|testimonial)s?\b/i,
]

/** True when a line presents something as what a customer said, wrote or called the product. */
export function claimsCustomerSpeech(text) {
  const s = String(text ?? '')
  return SPEECH_CLAIM.some((pattern) => pattern.test(s))
}

/**
 * Check every quotation in a sharpened hook against the review it points at.
 * Straight and curly double marks, single marks and guillemets all count as quotation marks.
 * Returns { ok, text, quoted, repaired }:
 *   ok        false when any quoted words are not in the review, or a quotation mark is left open
 *   text      the hook, with each quotation replaced by the review's exact slice when only the
 *             apostrophe style, the spacing or punctuation just inside the closing mark differed
 *   quoted    how many verbatim quotations the hook holds
 *   repaired  true when the text was changed
 */
// Asterisks, underscores and tildes around a phrase are quotation marks by another name: a model
// that was told not to invent quotes can still write *like this*. One stressed word is only stress,
// so its marks are simply removed.
const EMPHASIS_SPAN = /(?<![\p{L}\p{N}*_~])(\*{1,3}|_{1,3}|~{1,2})(?=\S)([^*_~]+?)(?<=\S)\1(?![\p{L}\p{N}*_~])/gu

/** First person lines read as a customer talking, so they get the Needs proof badge. */
export function speaksInFirstPerson(text) {
  return /(?<![\p{L}\p{N}'’])(?:I|I['’](?:m|ve|d|ll)|[Mm]y|[Mm]ine|[Mm]yself|[Mm]e)(?![\p{L}\p{N}])/u.test(String(text ?? ''))
}

export function checkQuotations(text, sources) {
  const given = String(text ?? '')
  const original = given.replace(EMPHASIS_SPAN, (whole, mark, inner) => (/["“”„‟«»‹›「」＂]/.test(inner) || !/\s/.test(inner.trim()) ? inner : `"${inner}"`))
  const spans = quotationSpans(original)
  if (hasStrayQuoteMark(original, spans)) return { ok: false, text: original, quoted: 0, repaired: false }
  let out = original
  let quoted = 0
  // Work from the end so earlier positions stay valid while the text is edited.
  for (const span of [...spans].reverse()) {
    const open = original[span.start]
    const close = original[span.end - 1]
    const inner = span.text.trim()
    let slice = ''
    let tail = ''
    for (const source of sources) {
      slice = verbatimSlice(source, inner)
      if (slice) break
    }
    if (!slice) {
      // "I used to dread receptions." with a full stop the customer never typed there: keep the
      // words, move the punctuation outside the marks.
      const trimmed = inner.replace(/[.,!?;:…]+$/, '')
      if (trimmed && trimmed !== inner) {
        for (const source of sources) {
          slice = verbatimSlice(source, trimmed)
          if (slice) break
        }
        if (slice) tail = inner.slice(trimmed.length)
      }
    }
    if (!slice) return { ok: false, text: original, quoted: 0, repaired: false }
    quoted += 1
    const rebuilt = `${open}${slice}${close}${tail}`
    if (rebuilt !== original.slice(span.start, span.end)) out = `${out.slice(0, span.start)}${rebuilt}${out.slice(span.end)}`
  }
  return { ok: true, text: out, quoted, repaired: out !== given }
}

/**
 * Check sharpened review hooks.
 *
 * - Each must point at a real quote (`dropped` counts the ones that do not, or that are too short
 *   or too long).
 * - Words inside quotation marks of any style must be a word for word slice of that review. If
 *   they are not, the hook is dropped, not kept with the marks removed (`fabricated`).
 * - A line that says what customers say, call or told someone must carry their exact words in
 *   quotation marks. Without them it is dropped (`unquoted`).
 * - A line that makes a never claim is dropped (`banned`).
 * - `repaired` counts hooks whose quotation was corrected to the review's exact characters.
 */
export function validateSharpened(payload, { quotes, taxonomy, reviews = [] }) {
  const items = listFrom(payload)
  if (!items) throw new ClaudeError('bad-json', ERROR_MESSAGES['bad-json'])
  const hooks = []
  const bannedClaims = []
  let dropped = 0
  let repaired = 0
  let fabricated = 0
  let unquoted = 0
  let banned = 0
  for (const item of items) {
    const index = Number.isInteger(item?.quoteIndex) ? item.quoteIndex : Number.parseInt(item?.quoteIndex, 10)
    const source = quotes.find((q) => q.index === index)
    let text = cleanText(item?.text)
    if (!source || !text || wordCount(text) < 2 || wordCount(text) > MAX_HOOK_WORDS) {
      dropped += 1
      continue
    }
    const reviewText = reviews.find((r) => r.id === source.quote?.reviewId)?.text || ''
    const checked = checkQuotations(text, [source.text, reviewText].filter((t) => typeof t === 'string' && t))
    if (!checked.ok) {
      fabricated += 1
      continue
    }
    const speech = claimsCustomerSpeech(checked.text)
    if (speech && checked.quoted === 0) {
      unquoted += 1
      continue
    }
    const claims = findNeverClaims(checked.text)
    if (claims.length > 0) {
      banned += 1
      bannedClaims.push(...claims)
      continue
    }
    if (checked.repaired) {
      repaired += 1
      text = checked.text
    }
    hooks.push({
      text,
      source: 'review',
      ai: true,
      personas: Array.isArray(source.quote?.personas) ? source.quote.personas : [],
      angle: source.theme?.angle || '',
      painPoint: source.theme?.painPoint || '',
      format: resolveId(item.format, taxonomy.formats || []),
      tone: resolveId(item.tone, taxonomy.tones || []),
      product: source.quote?.product || '',
      needsProof: item.needsProof === true || checked.quoted > 0 || speech || /\d/.test(text) || speaksInFirstPerson(text),
      score: null,
      quote: source.text,
      theme: source.theme?.label || '',
      themeId: source.theme?.id,
      reviewId: source.quote?.reviewId,
      rating: source.quote?.rating,
    })
  }
  return { hooks, dropped, repaired, fabricated, unquoted, banned, bannedClaims: describeNeverClaims(bannedClaims) }
}

/* ────────────────────────────── orchestration ────────────────────────────── */

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

let aiCounter = 0
function withAiIds(hooks, prefix) {
  return hooks.map((h) => ({ ...h, id: `${prefix}-${Date.now().toString(36)}-${(aiCounter += 1)}` }))
}

/** Why nothing usable came back, as full sentences. */
function nothingUsable(validated, total) {
  const parts = []
  if (validated.dropped > 0) parts.push(`${count(validated.dropped, 'idea')} had invalid tags or the wrong length`)
  if (validated.banned > 0) parts.push(`${count(validated.banned, 'idea')} made a claim MagMod cannot support (${validated.bannedClaims})`)
  if (parts.length === 0 || total === 0) return ERROR_MESSAGES.empty
  return `${ERROR_MESSAGES.empty} ${parts.join(', and ')}.`
}

/** Ask Claude for hooks. Throws ClaudeError when nothing usable comes back. */
export async function generateWithClaude({ apiKey, hooks: library, taxonomy, filters, count: asked, existing = [], fetchImpl, rng, maxRetries, signal, timeoutMs }) {
  const wanted = clampCount(asked)
  const anchors = pickAnchors({ hooks: library, filters, rng })
  const request = buildGenerateRequest({ taxonomy, filters, count: wanted, anchors })
  const payload = await requestClaude({ apiKey, ...request, fetchImpl, maxRetries, signal, timeoutMs: timeoutMs ?? waitLimitMs(wanted) })
  const validated = validateAiHooks(payload, { taxonomy, filters })
  const { hooks, removed } = dedupeHooks(validated.hooks, { against: [...library, ...existing] })
  const kept = withAiIds(hooks.slice(0, wanted), 'ai')
  if (kept.length === 0) {
    // Every valid idea was one the user already has: say that, not "nothing usable".
    if (validated.hooks.length > 0 && removed.length >= validated.hooks.length) throw new ClaudeError('repeats', ERROR_MESSAGES.repeats)
    throw new ClaudeError('empty', nothingUsable(validated, (listFrom(payload) || []).length))
  }
  return {
    hooks: kept,
    dropped: validated.dropped,
    repaired: validated.repaired,
    banned: validated.banned,
    bannedClaims: validated.bannedClaims,
    offFilter: kept.filter((h) => h.nearMatch).length,
    duplicatesRemoved: removed.length,
  }
}

/**
 * The one entry point the Generate tab uses.
 * source 'library' draws offline. source 'ai' asks Claude and, on any failure, falls back to the
 * library so the user always gets hooks. The returned `notice` says what happened in plain words.
 * `signal` cancels a request in flight: the library fills in and the notice says so.
 */
export async function generateHooks({ source, apiKey, hooks: library, taxonomy, filters, count: asked, avoidKeys, existing = [], fetchImpl, rng, maxRetries, signal, timeoutMs }) {
  const wanted = clampCount(asked)
  const offline = () => generateOffline({ hooks: library, filters, count: wanted, rng, avoidKeys })

  if (source !== 'ai') {
    const result = offline()
    return { ...result, usedSource: 'library', notice: null }
  }

  try {
    const ai = await generateWithClaude({ apiKey, hooks: library, taxonomy, filters, count: wanted, existing, fetchImpl, rng, maxRetries, signal, timeoutMs })
    let hooks = ai.hooks
    let topUp = 0
    let duplicatesRemoved = ai.duplicatesRemoved
    if (hooks.length < wanted) {
      // Claude came up short (duplicates, invalid tags). Top up from the library.
      const fill = generateOffline({ hooks: library, filters, count: wanted - hooks.length, rng, avoidKeys, exclude: hooks })
      topUp = fill.hooks.length
      duplicatesRemoved += fill.duplicatesRemoved
      hooks = [...hooks, ...fill.hooks]
    }
    const notes = []
    if (ai.dropped > 0) notes.push(`${ai.dropped} ${ai.dropped === 1 ? 'idea was' : 'ideas were'} dropped for invalid tags or length.`)
    if (ai.banned > 0) notes.push(`${ai.banned} ${ai.banned === 1 ? 'idea was' : 'ideas were'} removed for making a claim MagMod cannot support (${ai.bannedClaims}).`)
    if (ai.offFilter > 0) notes.push(`${ai.offFilter} ${ai.offFilter === 1 ? 'hook is' : 'hooks are'} tagged outside your filters and marked as ${ai.offFilter === 1 ? 'a near match' : 'near matches'}.`)
    if (topUp > 0) notes.push(`${topUp} library ${topUp === 1 ? 'hook was' : 'hooks were'} added to reach ${wanted}.`)
    return {
      hooks,
      requested: wanted,
      exactAvailable: null,
      exactUsed: ai.hooks.length - ai.offFilter,
      // Near matches drawn from the library to fill the set. Claude's own are counted in aiNear.
      nearUsed: hooks.filter((h) => h.nearMatch && h.source !== 'ai').length,
      aiNear: ai.offFilter,
      banned: ai.banned,
      duplicatesRemoved,
      shortBy: Math.max(0, wanted - hooks.length),
      usedSource: 'ai',
      aiCount: ai.hooks.length,
      notice: notes.length ? { kind: 'info', text: `Claude returned ${count(ai.hooks.length, 'usable hook')}. ${notes.join(' ')}` } : null,
    }
  } catch (error) {
    const result = offline()
    const reason = describeClaudeError(error)
    const kind = error instanceof ClaudeError ? error.kind : 'unknown'
    return {
      ...result,
      usedSource: 'library',
      fellBack: true,
      errorKind: kind,
      // Cancelling is the user's own choice, so it is a plain note. Everything else is an error.
      notice: { kind: kind === 'cancelled' ? 'info' : 'error', text: `${reason} Showing hooks from the seed library instead.` },
    }
  }
}

/** The line shown after a successful Sharpen: what was added, what was left out and why. */
export function describeSharpened(result) {
  const added = `Claude added ${count(result.hooks.length, 'sharpened hook')}.`
  const out = []
  if (result.fabricated > 0) out.push(`${result.fabricated} put words in quotation marks that are not in the review`)
  if (result.unquoted > 0) out.push(`${result.unquoted} said what customers say without quoting their exact words`)
  if (result.banned > 0) out.push(`${result.banned} made a claim MagMod cannot support (${result.bannedClaims})`)
  if (result.dropped > 0) out.push(`${result.dropped} had no matching quote or the wrong length`)
  if (result.duplicatesRemoved > 0) out.push(`${result.duplicatesRemoved} repeated a line you already have`)
  const leftOut = out.reduce((sum, part) => sum + Number.parseInt(part, 10), 0)
  const dropped = leftOut > 0 ? ` ${leftOut} more ${leftOut === 1 ? 'was' : 'were'} left out: ${out.join(', ')}.` : ''
  const fixed = result.repaired > 0 ? ` ${result.repaired} had ${result.repaired === 1 ? 'a quotation' : 'quotations'} corrected to match the review word for word.` : ''
  return `${added}${dropped}${fixed} Each one still shows the quote it came from.`
}

/**
 * "Sharpen with Claude" for review hooks. Throws ClaudeError; the caller keeps the offline hooks.
 * `signal` cancels the request. The result carries `summary`, the line to show the user.
 */
export async function sharpenWithClaude({ apiKey, taxonomy, quotes, reviews, count: asked, against = [], fetchImpl, maxRetries, signal, timeoutMs }) {
  if (!quotes || quotes.length === 0) throw new ClaudeError('empty', 'There are no review quotes to sharpen yet.')
  const request = buildSharpenRequest({ taxonomy, quotes, count: asked })
  const payload = await requestClaude({ apiKey, ...request, fetchImpl, maxRetries, signal, timeoutMs: timeoutMs ?? WAIT_LIMIT_MS })
  const validated = validateSharpened(payload, { quotes, taxonomy, reviews })
  const { hooks, removed } = dedupeHooks(validated.hooks, { against })
  const result = { ...validated, hooks: withAiIds(hooks, 'review-ai'), duplicatesRemoved: removed.length }
  if (hooks.length === 0) {
    const total = (listFrom(payload) || []).length
    if (total === 0) throw new ClaudeError('empty', ERROR_MESSAGES.empty)
    const why = describeSharpened(result).replace(/^Claude added 0 sharpened hooks\.\s*/, '').replace(/\s*Each one still shows the quote it came from\.$/, '')
    throw new ClaudeError('empty', `Claude did not return any usable hooks.${why ? ` ${why.replace(/^(\d+) more (was|were) left out/, '$1 $2 left out')}` : ''}`)
  }
  return { ...result, summary: describeSharpened(result) }
}
