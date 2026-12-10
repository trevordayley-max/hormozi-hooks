// Claude integration: prompt building, the API call (official Anthropic SDK, loaded on demand),
// response validation and repair, and the automatic fallback to the offline library.
//
// The API key is only ever handed to the SDK client below, whose base URL is pinned to
// https://api.anthropic.com. It is never logged, never put in a URL and never sent anywhere else.

import { DIMENSIONS, indexTaxonomy, labelFor } from './taxonomy.js'
import { BRAND_CONTEXT, HOOK_RULES, NEVER_CLAIM, PRODUCTS, PRODUCT_NAMES } from './brandContext.js'
import { generateOffline, clampCount, sortHooks } from './generator.js'
import { dedupeHooks } from './dedupe.js'
import { stripDashes, wordCount, normalizeText } from './text.js'
import { quotedSpans } from './reviews.js'

export const CLAUDE_MODEL = 'claude-sonnet-5-5'
export const ANTHROPIC_BASE_URL = 'https://api.anthropic.com'
// Opt in to server side refusal fallback: if a safety classifier declines a request, Anthropic
// retries it on the model it recommends instead of returning nothing.
export const FALLBACK_BETA = 'server-side-fallback-2026-07-01'
const MAX_TOKENS = 16000
const REQUEST_TIMEOUT_MS = 120_000
const MAX_HOOK_WORDS = 30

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
  auth: 'Anthropic rejected the API key (401). Check it or replace it in Settings.',
  permission: 'This API key is not allowed to use that model (403). Check the key and workspace in the Anthropic Console.',
  'not-found': `The model ${CLAUDE_MODEL} is not available to this API key (404).`,
  billing: 'Anthropic reported a billing problem on this account (402). Check your plan and credits.',
  'rate-limit': 'Claude is rate limited right now (429). Wait a minute and try again.',
  timeout: 'Claude took too long to answer. Try again, or ask for fewer hooks.',
  network: 'Could not reach api.anthropic.com. Check your internet connection.',
  server: 'Anthropic is having trouble right now. Try again shortly.',
  'bad-request': 'Anthropic did not accept the request (400).',
  'bad-json': 'Claude answered in a format the app could not read.',
  truncated: 'Claude ran out of room before finishing its answer. Ask for fewer hooks.',
  refusal: 'Claude declined this request.',
  empty: 'Claude did not return any usable hooks.',
  unknown: 'Something went wrong while talking to Claude.',
}

export function describeClaudeError(error) {
  if (error instanceof ClaudeError) return error.message
  return ERROR_MESSAGES.unknown
}

/** Map an SDK error to a ClaudeError using the typed error classes, most specific first. */
function toClaudeError(error, Anthropic) {
  if (error instanceof ClaudeError) return error
  const make = (kind, status) => new ClaudeError(kind, ERROR_MESSAGES[kind], { status, cause: error })
  if (error instanceof Anthropic.AuthenticationError) return make('auth', 401)
  if (error instanceof Anthropic.PermissionDeniedError) return make('permission', 403)
  if (error instanceof Anthropic.NotFoundError) return make('not-found', 404)
  if (error instanceof Anthropic.RateLimitError) return make('rate-limit', 429)
  if (error instanceof Anthropic.BadRequestError) return make('bad-request', 400)
  if (error instanceof Anthropic.APIConnectionTimeoutError) return make('timeout')
  if (error instanceof Anthropic.APIConnectionError) return make('network')
  if (error instanceof Anthropic.APIError) {
    if (error.status === 402) return make('billing', 402)
    if (typeof error.status === 'number' && error.status >= 500) return make('server', error.status)
    return make('unknown', error.status)
  }
  // A failed fetch in the browser (offline, blocked, CORS) surfaces as a TypeError.
  if (error instanceof TypeError) return make('network')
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
 */
export async function requestClaude({ apiKey, system, user, schema, fetchImpl, maxRetries = 1, signal }) {
  const key = String(apiKey || '').trim()
  if (!key) throw new ClaudeError('no-key', ERROR_MESSAGES['no-key'])

  // Loaded on demand so the SDK is not part of the first page load.
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  const client = new Anthropic({
    apiKey: key,
    baseURL: ANTHROPIC_BASE_URL,
    // This is a local, bring your own key tool: the key belongs to the person using the browser.
    dangerouslyAllowBrowser: true,
    maxRetries,
    timeout: REQUEST_TIMEOUT_MS,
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

  let message
  try {
    try {
      message = await client.beta.messages.create({ ...params, betas: [FALLBACK_BETA], fallbacks: 'default' }, { signal })
    } catch (error) {
      // Accounts without the refusal fallback beta get a 400 for the header. The feature is
      // optional here, so send the same request once more without it.
      if (!(error instanceof Anthropic.BadRequestError)) throw error
      message = await client.messages.create(params, { signal })
    }
  } catch (error) {
    throw toClaudeError(error, Anthropic)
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

/**
 * Check every hook Claude returned. Invalid ids are repaired from the selected filters when the
 * user picked something for that dimension; otherwise the item is dropped. Nothing with an
 * unknown id ever reaches the UI.
 */
export function validateAiHooks(payload, { taxonomy, filters }) {
  const items = listFrom(payload)
  if (!items) throw new ClaudeError('bad-json', ERROR_MESSAGES['bad-json'])
  const hooks = []
  let dropped = 0
  let repaired = 0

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
      const selected = (filters?.[dim.key] || []).filter((id) => entries.some((e) => e.id === id))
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
    hook.product = cleanProduct(item.product)
    // A number in a hook is a claim someone has to be able to back up.
    hook.needsProof = item.needsProof === true || /\d/.test(text)
    if (wasRepaired) repaired += 1
    hooks.push(hook)
  }
  return { hooks, dropped, repaired }
}

/** Check sharpened review hooks: each must point at a real quote, and quoted words must be verbatim. */
export function validateSharpened(payload, { quotes, taxonomy, reviews = [] }) {
  const items = listFrom(payload)
  if (!items) throw new ClaudeError('bad-json', ERROR_MESSAGES['bad-json'])
  const hooks = []
  let dropped = 0
  let repaired = 0
  for (const item of items) {
    const index = Number.isInteger(item?.quoteIndex) ? item.quoteIndex : Number.parseInt(item?.quoteIndex, 10)
    const source = quotes.find((q) => q.index === index)
    let text = cleanText(item?.text)
    if (!source || !text || wordCount(text) < 2 || wordCount(text) > MAX_HOOK_WORDS) {
      dropped += 1
      continue
    }
    // Words inside quotation marks must exist in the review exactly. If they do not, the marks
    // come off so the line reads as a paraphrase rather than a made up quotation.
    const reviewText = reviews.find((r) => r.id === source.quote.reviewId)?.text || source.text
    const fabricated = quotedSpans(text).some((span) => !reviewText.includes(span) && !source.text.includes(span))
    if (fabricated) {
      text = text.replace(/["“”]/g, '').replace(/\s+/g, ' ').trim()
      repaired += 1
    }
    hooks.push({
      text,
      source: 'review',
      ai: true,
      personas: source.quote.personas || [],
      angle: source.theme.angle || '',
      painPoint: source.theme.painPoint || '',
      format: resolveId(item.format, taxonomy.formats || []),
      tone: resolveId(item.tone, taxonomy.tones || []),
      product: source.quote.product || '',
      needsProof: item.needsProof === true || quotedSpans(text).length > 0 || /\d/.test(text),
      score: null,
      quote: source.text,
      theme: source.theme.label,
      themeId: source.theme.id,
      reviewId: source.quote.reviewId,
      rating: source.quote.rating,
    })
  }
  return { hooks, dropped, repaired }
}

/* ────────────────────────────── orchestration ────────────────────────────── */

let aiCounter = 0
function withAiIds(hooks, prefix) {
  return hooks.map((h) => ({ ...h, id: `${prefix}-${Date.now().toString(36)}-${(aiCounter += 1)}` }))
}

/** Ask Claude for hooks. Throws ClaudeError when nothing usable comes back. */
export async function generateWithClaude({ apiKey, hooks: library, taxonomy, filters, count, existing = [], fetchImpl, rng, maxRetries }) {
  const anchors = pickAnchors({ hooks: library, filters, rng })
  const request = buildGenerateRequest({ taxonomy, filters, count, anchors })
  const payload = await requestClaude({ apiKey, ...request, fetchImpl, maxRetries })
  const validated = validateAiHooks(payload, { taxonomy, filters })
  const { hooks, removed } = dedupeHooks(validated.hooks, { against: [...library, ...existing] })
  const kept = withAiIds(hooks.slice(0, clampCount(count)), 'ai')
  if (kept.length === 0) throw new ClaudeError('empty', ERROR_MESSAGES.empty)
  return { hooks: kept, dropped: validated.dropped, repaired: validated.repaired, duplicatesRemoved: removed.length }
}

/**
 * The one entry point the Generate tab uses.
 * source 'library' draws offline. source 'ai' asks Claude and, on any failure, falls back to the
 * library so the user always gets hooks. The returned `notice` says what happened in plain words.
 */
export async function generateHooks({ source, apiKey, hooks: library, taxonomy, filters, count, avoidKeys, existing = [], fetchImpl, rng, maxRetries }) {
  const wanted = clampCount(count)
  const offline = () => generateOffline({ hooks: library, filters, count: wanted, rng, avoidKeys })

  if (source !== 'ai') {
    const result = offline()
    return { ...result, usedSource: 'library', notice: null }
  }

  try {
    const ai = await generateWithClaude({ apiKey, hooks: library, taxonomy, filters, count: wanted, existing, fetchImpl, rng, maxRetries })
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
    if (ai.dropped > 0) notes.push(`${ai.dropped} ${ai.dropped === 1 ? 'idea was' : 'ideas were'} dropped for invalid tags or length`)
    if (topUp > 0) notes.push(`${topUp} library ${topUp === 1 ? 'hook was' : 'hooks were'} added to reach ${wanted}`)
    return {
      hooks,
      requested: wanted,
      exactAvailable: null,
      exactUsed: ai.hooks.length,
      nearUsed: hooks.filter((h) => h.nearMatch).length,
      duplicatesRemoved,
      shortBy: Math.max(0, wanted - hooks.length),
      usedSource: 'ai',
      aiCount: ai.hooks.length,
      notice: notes.length ? { kind: 'info', text: `Claude returned ${ai.hooks.length} usable ${ai.hooks.length === 1 ? 'hook' : 'hooks'}: ${notes.join(', ')}.` } : null,
    }
  } catch (error) {
    const result = offline()
    const reason = describeClaudeError(error)
    return {
      ...result,
      usedSource: 'library',
      fellBack: true,
      errorKind: error instanceof ClaudeError ? error.kind : 'unknown',
      notice: { kind: 'error', text: `${reason} Showing hooks from the seed library instead.` },
    }
  }
}

/** "Sharpen with Claude" for review hooks. Throws ClaudeError; the caller keeps the offline hooks. */
export async function sharpenWithClaude({ apiKey, taxonomy, quotes, reviews, count, against = [], fetchImpl, maxRetries }) {
  if (!quotes || quotes.length === 0) throw new ClaudeError('empty', 'There are no review quotes to sharpen yet.')
  const request = buildSharpenRequest({ taxonomy, quotes, count })
  const payload = await requestClaude({ apiKey, ...request, fetchImpl, maxRetries })
  const validated = validateSharpened(payload, { quotes, taxonomy, reviews })
  const { hooks, removed } = dedupeHooks(validated.hooks, { against })
  if (hooks.length === 0) throw new ClaudeError('empty', ERROR_MESSAGES.empty)
  return { hooks: withAiIds(hooks, 'review-ai'), dropped: validated.dropped, repaired: validated.repaired, duplicatesRemoved: removed.length }
}
