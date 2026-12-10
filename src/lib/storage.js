// localStorage wrapper. Every call is guarded so the app keeps working when storage is blocked,
// full, or missing (private windows, tests under Node). When a value cannot be written to the
// browser it is kept in memory for the session and the store says so, so the UI can tell the user.

export const STORAGE_KEYS = {
  favorites: 'magmod-hook-lab:favorites:v1',
  apiKey: 'magmod-hook-lab:anthropic-api-key',
  prefs: 'magmod-hook-lab:prefs:v1',
}

const PROBE_KEY = 'magmod-hook-lab:probe'

function defaultBackend() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage
  } catch {
    // Access can throw when storage is disabled.
  }
  return null
}

const isQuotaError = (error) => {
  const name = String(error?.name || '')
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || error?.code === 22 || error?.code === 1014
}

/**
 * Storage health:
 *   'ok'      values reach the browser's storage
 *   'full'    the browser refused a write because the quota is used up
 *   'blocked' there is no usable storage at all (blocked site data, some private windows, Node)
 */
export function createStore(backend = defaultBackend()) {
  const memory = new Map()
  // Keys whose latest value only exists in memory, because the write to the browser failed.
  const unsaved = new Set()
  let status = backend ? 'ok' : 'blocked'

  const fail = (error) => {
    status = isQuotaError(error) ? 'full' : 'blocked'
  }

  // Find out at the start whether writes work, so the UI never claims a save that will not happen.
  if (backend) {
    try {
      backend.setItem(PROBE_KEY, '1')
      backend.removeItem(PROBE_KEY)
    } catch (error) {
      fail(error)
    }
  }

  const read = (key) => {
    if (unsaved.has(key)) return memory.has(key) ? memory.get(key) : null
    try {
      if (backend) return backend.getItem(key)
    } catch {
      // fall through to memory
    }
    return memory.has(key) ? memory.get(key) : null
  }
  const write = (key, value) => {
    memory.set(key, value)
    if (!backend) {
      unsaved.add(key)
      return false
    }
    try {
      backend.setItem(key, value)
      // Some blocked modes accept the call and drop the value. Read it back to be sure.
      if (backend.getItem(key) !== value) throw new Error('The value did not stick')
      unsaved.delete(key)
      status = 'ok'
      return true
    } catch (error) {
      unsaved.add(key)
      fail(error)
      return false
    }
  }
  const remove = (key) => {
    memory.delete(key)
    unsaved.delete(key)
    try {
      if (backend) backend.removeItem(key)
    } catch {
      // nothing to do
    }
  }
  return {
    getString(key) {
      const v = read(key)
      return typeof v === 'string' ? v : ''
    },
    setString(key, value) {
      return write(key, String(value))
    },
    getJson(key, fallback) {
      const raw = read(key)
      if (raw === null || raw === undefined || raw === '') return fallback
      try {
        const parsed = JSON.parse(raw)
        return parsed ?? fallback
      } catch {
        return fallback
      }
    },
    setJson(key, value) {
      return write(key, JSON.stringify(value))
    },
    remove,
    /** What the browser itself holds for a key right now, ignoring anything kept only in memory. */
    getStoredJson(key, fallback) {
      try {
        const raw = backend ? backend.getItem(key) : null
        if (raw === null || raw === undefined || raw === '') return fallback
        return JSON.parse(raw) ?? fallback
      } catch {
        return fallback
      }
    },
    /** True when the latest value for this key never reached the browser's storage. */
    isUnsaved(key) {
      return unsaved.has(key)
    },
    /** 'ok', 'full' or 'blocked'. See the note above createStore. */
    get status() {
      return status
    },
    get persistent() {
      return status === 'ok'
    },
  }
}

/** Plain words for a storage problem, or '' when storage works. */
export function describeStorageProblem(status) {
  if (status === 'full') {
    return "This browser's storage for this site is full. Changes to favorites and the API key are not being saved, and will be gone when you reload or close this tab. Export what you need to CSV, or free up space in the browser's site data settings."
  }
  if (status === 'blocked') {
    return 'This browser is blocking storage for this site. Favorites and the API key are kept in this tab only, and will be gone when you reload or close it. Export what you need to CSV, or allow site data for this page.'
  }
  return ''
}

/** Show only enough of a key to recognise it. */
export function maskKey(key) {
  const k = String(key || '').trim()
  if (!k) return ''
  if (k.length <= 12) return `${k.slice(0, 2)}${'•'.repeat(6)}`
  return `${k.slice(0, 7)}${'•'.repeat(8)}${k.slice(-4)}`
}

export function looksLikeAnthropicKey(key) {
  return /^sk-ant-[A-Za-z0-9_-]{16,}$/.test(String(key || '').trim())
}

// Things copy and paste adds around a key: every kind of whitespace (line breaks, tabs, non
// breaking and zero width spaces, the byte order mark) and quotation marks of any style.
const KEY_WHITESPACE = /[\s\u00A0\u1680\u180E\u2000-\u200F\u2028\u2029\u202F\u205F\u2060\u3000\uFEFF]+/g
const KEY_QUOTES = /["'`\u2018\u2019\u201A\u201B\u201C\u201D\u201E\u201F\u00AB\u00BB\u2039\u203A\u2032\u2033]+/g

/** Remove what a paste can add to a key: whitespace anywhere and quotation marks of any style. */
export function cleanApiKey(value) {
  return String(value ?? '')
    .replace(KEY_WHITESPACE, '')
    .replace(KEY_QUOTES, '')
}

/**
 * Clean a pasted key and check it can be a key at all. API keys are printable ASCII with no
 * spaces. Anything else cannot be sent in a request header, so it is refused here with a message
 * about the key rather than failing later as if the network were down.
 * Returns { key, ok, problem, message }. problem is '', 'empty' or 'characters'.
 */
export function checkApiKey(value) {
  const key = cleanApiKey(value)
  if (!key) return { key: '', ok: false, problem: 'empty', message: 'Paste a key first.' }
  const odd = [...key].filter((ch) => ch < '!' || ch > '~')
  if (odd.length > 0) {
    const shown = [...new Set(odd)].slice(0, 3).map((ch) => `"${ch}"`)
    const examples = shown.length === 1 ? shown[0] : `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`
    return {
      key,
      ok: false,
      problem: 'characters',
      message: `This key has characters an API key never contains (${examples}). It was probably damaged when it was copied. Copy it again from the Anthropic Console.`,
    }
  }
  return { key, ok: true, problem: '', message: '' }
}
