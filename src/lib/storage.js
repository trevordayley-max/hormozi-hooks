// localStorage wrapper. Every call is guarded so the app keeps working when storage is blocked,
// full, or missing (private windows, tests under Node).

export const STORAGE_KEYS = {
  favorites: 'magmod-hook-lab:favorites:v1',
  apiKey: 'magmod-hook-lab:anthropic-api-key',
  prefs: 'magmod-hook-lab:prefs:v1',
}

function defaultBackend() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage
  } catch {
    // Access can throw when storage is disabled.
  }
  return null
}

export function createStore(backend = defaultBackend()) {
  const memory = new Map()
  const read = (key) => {
    try {
      if (backend) return backend.getItem(key)
    } catch {
      // fall through to memory
    }
    return memory.has(key) ? memory.get(key) : null
  }
  const write = (key, value) => {
    memory.set(key, value)
    try {
      if (backend) backend.setItem(key, value)
      return true
    } catch {
      return false
    }
  }
  const remove = (key) => {
    memory.delete(key)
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
  }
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
