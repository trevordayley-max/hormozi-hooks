import { Component, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppContext } from './context.js'
import { taxonomy, taxonomyIndex, library, libraryDuplicatesRemoved } from './data/index.js'
import { STORAGE_KEYS, checkApiKey, cleanApiKey, createStore, describeStorageProblem } from './lib/storage.js'
import { hookKey } from './lib/dedupe.js'
import { addFavoriteTo, mergeFavorites, removeFavoriteFrom, sameFavorites, sanitizeFavorites } from './lib/favorites.js'
import { copyText } from './lib/clipboard.js'
import GenerateTab from './components/GenerateTab.jsx'
import LibraryTab from './components/LibraryTab.jsx'
import ReviewsTab from './components/ReviewsTab.jsx'
import FavoritesTab from './components/FavoritesTab.jsx'
import SettingsTab from './components/SettingsTab.jsx'
import { IconBooks, IconGear, IconQuote, IconSpark, IconStar } from './components/icons.jsx'

const TABS = [
  { id: 'generate', label: 'Generate', Icon: IconSpark, Panel: GenerateTab },
  { id: 'library', label: 'Library', Icon: IconBooks, Panel: LibraryTab },
  { id: 'reviews', label: 'Reviews', Icon: IconQuote, Panel: ReviewsTab },
  { id: 'favorites', label: 'Favorites', Icon: IconStar, Panel: FavoritesTab },
  { id: 'settings', label: 'Settings', Icon: IconGear, Panel: SettingsTab },
]

const store = createStore()
const tabFromHash = () => {
  const id = window.location.hash.replace(/^#\/?/, '')
  return TABS.some((t) => t.id === id) ? id : TABS[0].id
}

// A trailing non breaking space, added on every second repeat, makes a screen reader read the
// same message again without the live region ever being empty.
const REPEAT_MARK = String.fromCharCode(160)

/**
 * Favorites are stored as full copies, because AI and review hooks exist nowhere else. Whatever
 * comes back out of storage is cleaned first: a damaged entry is skipped, never rendered.
 */
const readFavorites = () => sanitizeFavorites(store.getJson(STORAGE_KEYS.favorites, []))
const readStoredFavorites = () => sanitizeFavorites(store.getStoredJson(STORAGE_KEYS.favorites, []))
const readApiKey = () => cleanApiKey(store.getString(STORAGE_KEYS.apiKey))
/** Why the last write did not reach the browser, for the toast that follows it. */
const notSavedReason = () => `This browser's storage is ${store.status === 'full' ? 'full' : 'blocked'}, so it will not be saved.`

/* ───────────── error recovery ───────────── */

/** Shown in place of the app, or of one tab, when rendering throws. Uses nothing from the app itself. */
function RecoveryScreen({ error, scope, onRetry }) {
  const [confirming, setConfirming] = useState(false)
  const whole = scope === 'app'
  const message = typeof error?.message === 'string' && error.message ? error.message : 'No details were given.'
  const clearFavorites = () => {
    store.remove(STORAGE_KEYS.favorites)
    window.location.reload()
  }
  return (
    <div className={`error-screen${whole ? ' is-app' : ''}`} role="alert" data-testid="error-screen">
      <p className="eyebrow">Something broke</p>
      {whole ? <h1 className="page-title">The app hit an error</h1> : <h2 className="page-title">This tab hit an error</h2>}
      <p className="error-screen-text">
        Nothing has been deleted. Your saved favorites and API key are still in this browser. Reloading fixes most problems. If the error comes back after a reload, a damaged saved
        favorite is the usual cause, and clearing the saved favorites will get you going again.
      </p>
      <div className="error-screen-actions">
        <button type="button" className="btn btn-primary btn-small" data-testid="error-reload" onClick={() => window.location.reload()}>
          Reload the app
        </button>
        {onRetry && (
          <button type="button" className="btn btn-hollow btn-small" data-testid="error-retry" onClick={onRetry}>
            Try again without reloading
          </button>
        )}
        {confirming ? (
          <>
            <button type="button" className="btn btn-hollow btn-small is-danger" data-testid="error-clear-favorites-confirm" onClick={clearFavorites}>
              Yes, clear favorites and reload
            </button>
            <button type="button" className="btn btn-hollow btn-small" onClick={() => setConfirming(false)}>
              Keep them
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-hollow btn-small" data-testid="error-clear-favorites" onClick={() => setConfirming(true)}>
            Clear saved favorites
          </button>
        )}
      </div>
      <details className="error-screen-details">
        <summary>What the error said</summary>
        <p data-testid="error-message">{message}</p>
      </details>
    </div>
  )
}

/** Catches anything thrown while rendering, so a bad value never leaves a blank page. */
class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error: error || new Error('Unknown error') }
  }

  render() {
    if (!this.state.error) return this.props.children
    return <RecoveryScreen error={this.state.error} scope={this.props.scope} onRetry={() => this.setState({ error: null })} />
  }
}

/* ───────────── the app ───────────── */

function AppShell() {
  const [tab, setTab] = useState(tabFromHash)
  const [loaded] = useState(readFavorites)
  const [favorites, setFavorites] = useState(loaded.favorites)
  const [favoritesSkipped, setFavoritesSkipped] = useState(loaded.skipped)
  const [apiKey, setApiKey] = useState(readApiKey)
  const [storageStatus, setStorageStatus] = useState(store.status)
  const [live, setLive] = useState({ text: '', repeat: 0 })
  const [toast, setToast] = useState(null)
  const toastTimer = useRef(null)
  const tabRefs = useRef({})
  // Hooks removed in this tab while storage was refusing writes. Another tab's list must not
  // bring them back when the two are joined.
  const removedUnsaved = useRef(new Set())

  useEffect(() => {
    const onHash = () => setTab(tabFromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const goTo = useCallback((id) => {
    setTab(id)
    if (window.location.hash !== `#/${id}`) window.history.replaceState(null, '', `#/${id}`)
    window.scrollTo(0, 0)
  }, [])

  useEffect(() => {
    document.title = `${TABS.find((t) => t.id === tab).label} | MagMod Hook Lab`
  }, [tab])

  /** Screen reader announcement only. The text is in the live region as soon as this runs. */
  const announce = useCallback((message) => {
    const text = String(message ?? '')
    setLive((current) => ({ text, repeat: current.text === text ? current.repeat + 1 : 0 }))
  }, [])

  /** Announcement plus a short visible confirmation. */
  const flash = useCallback(
    (message) => {
      announce(message)
      setToast({ id: Date.now(), message })
      clearTimeout(toastTimer.current)
      toastTimer.current = setTimeout(() => setToast(null), 2600)
    },
    [announce],
  )

  /**
   * Every change to favorites starts from what storage holds right now, not from what this tab
   * last rendered, so a second open tab never overwrites the first. Returns true when the new list
   * reached the browser's storage.
   */
  const commitFavorites = useCallback((change) => {
    const next = change(readFavorites().favorites)
    const saved = store.setJson(STORAGE_KEYS.favorites, next)
    if (saved) removedUnsaved.current.clear()
    setFavorites(next)
    setFavoritesSkipped(0)
    setStorageStatus(store.status)
    return saved
  }, [])

  // Another tab changed favorites or the key: take the change on board.
  useEffect(() => {
    const adopt = (list) => setFavorites((current) => (sameFavorites(current, list) ? current : list))
    const refresh = ({ fromOtherTab }) => {
      if (store.isUnsaved(STORAGE_KEYS.favorites)) {
        // This tab holds favorites that never reached storage. Join the two lists, then try to save.
        if (fromOtherTab) {
          const theirs = readStoredFavorites().favorites.filter((hook) => !removedUnsaved.current.has(hookKey(hook)))
          const merged = mergeFavorites(readFavorites().favorites, theirs)
          if (store.setJson(STORAGE_KEYS.favorites, merged)) removedUnsaved.current.clear()
          adopt(merged)
        }
      } else {
        const stored = readFavorites()
        adopt(stored.favorites)
        setFavoritesSkipped(stored.skipped)
      }
      if (!store.isUnsaved(STORAGE_KEYS.apiKey)) setApiKey(readApiKey())
      setStorageStatus(store.status)
    }
    const onStorage = (event) => {
      if (event.key === null || event.key === STORAGE_KEYS.favorites || event.key === STORAGE_KEYS.apiKey) refresh({ fromOtherTab: true })
    }
    // Storage events are not delivered to a tab that was frozen in the background, so look again
    // whenever the tab comes back.
    const onReturn = () => refresh({ fromOtherTab: false })
    const onVisible = () => {
      if (document.visibilityState === 'visible') onReturn()
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener('focus', onReturn)
    window.addEventListener('pageshow', onReturn)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('focus', onReturn)
      window.removeEventListener('pageshow', onReturn)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  const favoriteKeys = useMemo(() => new Set(favorites.map((h) => hookKey(h))), [favorites])
  const isFavorite = useCallback((hook) => favoriteKeys.has(hookKey(hook)), [favoriteKeys])
  const toggleFavorite = useCallback(
    (hook) => {
      const key = hookKey(hook)
      if (!key) return
      const exists = favoriteKeys.has(key)
      const saved = commitFavorites((current) => (exists ? removeFavoriteFrom(current, hook) : addFavoriteTo(current, hook)))
      if (!saved && exists) removedUnsaved.current.add(key)
      if (!exists) removedUnsaved.current.delete(key)
      if (exists) flash('Removed from favorites.')
      else flash(saved ? 'Added to favorites.' : `Added for this tab only. ${notSavedReason()}`)
    },
    [favoriteKeys, commitFavorites, flash],
  )
  const clearFavorites = useCallback(() => {
    const before = readFavorites().favorites
    const saved = commitFavorites(() => [])
    if (!saved) for (const hook of before) removedUnsaved.current.add(hookKey(hook))
    flash('Favorites cleared.')
  }, [commitFavorites, flash])

  const copyHook = useCallback(
    async (hook) => {
      const ok = await copyText(hook.text)
      flash(ok ? 'Copied to clipboard.' : 'Copy failed. Select the text and copy it by hand.')
      return ok
    },
    [flash],
  )
  const copyAll = useCallback(
    async (hooks) => {
      if (hooks.length === 0) return false
      const ok = await copyText(hooks.map((h) => h.text).join('\n'))
      flash(ok ? `Copied ${hooks.length} ${hooks.length === 1 ? 'hook' : 'hooks'} to clipboard.` : 'Copy failed. Use Export CSV instead.')
      return ok
    },
    [flash],
  )

  /**
   * Clean and check a pasted key, then keep it. Returns { ok, key, saved, cleaned, message }.
   * A key with characters no key contains is refused, with a message about the key.
   */
  const saveApiKey = useCallback(
    (value) => {
      const checked = checkApiKey(value)
      if (!checked.ok) return { ok: false, key: '', saved: false, cleaned: false, message: checked.message }
      const saved = store.setString(STORAGE_KEYS.apiKey, checked.key)
      setApiKey(checked.key)
      setStorageStatus(store.status)
      flash(saved ? 'API key saved on this device.' : `API key kept for this tab only. ${notSavedReason()}`)
      return { ok: true, key: checked.key, saved, cleaned: checked.key !== String(value ?? '').trim(), message: '' }
    },
    [flash],
  )
  const removeApiKey = useCallback(() => {
    store.remove(STORAGE_KEYS.apiKey)
    setApiKey('')
    setStorageStatus(store.status)
    flash('API key removed.')
  }, [flash])

  const storagePersistent = storageStatus === 'ok'
  // True when the key on screen is the one the browser has stored, not a copy held by this tab.
  const apiKeySaved = Boolean(apiKey) && !store.isUnsaved(STORAGE_KEYS.apiKey)
  const context = useMemo(
    () => ({
      taxonomy,
      taxonomyIndex,
      library,
      libraryDuplicatesRemoved,
      favorites,
      favoritesSkipped,
      isFavorite,
      toggleFavorite,
      clearFavorites,
      copyHook,
      copyAll,
      apiKey,
      apiKeySaved,
      saveApiKey,
      removeApiKey,
      storageStatus,
      storagePersistent,
      announce,
      goTo,
    }),
    [favorites, favoritesSkipped, isFavorite, toggleFavorite, clearFavorites, copyHook, copyAll, apiKey, apiKeySaved, saveApiKey, removeApiKey, storageStatus, storagePersistent, announce, goTo],
  )

  const onTabKey = (event) => {
    const index = TABS.findIndex((t) => t.id === tab)
    let next = -1
    if (event.key === 'ArrowRight') next = (index + 1) % TABS.length
    else if (event.key === 'ArrowLeft') next = (index - 1 + TABS.length) % TABS.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = TABS.length - 1
    if (next === -1) return
    event.preventDefault()
    goTo(TABS[next].id)
    tabRefs.current[TABS[next].id]?.focus()
  }

  /** The skip link goes past the header and the filters, to the main controls of the open tab. */
  const skipToContent = (event) => {
    event.preventDefault()
    const panel = document.getElementById(`panel-${tab}`)
    const target = panel?.querySelector('[data-skip-target]') || panel
    if (!target) return
    target.focus({ preventScroll: true })
    target.scrollIntoView({ block: 'start' })
  }

  return (
    <AppContext.Provider value={context}>
      <a className="skip-link" href="#main" data-testid="skip-link" onClick={skipToContent}>
        Skip to content
      </a>
      <header className="site-header">
        <div className="site-header-inner">
          <a className="brand" href="#/generate" onClick={() => goTo('generate')} aria-label="MagMod Hook Lab home">
            <img src={`${import.meta.env.BASE_URL}assets/logos/magmod-primary.svg`} alt="MagMod" className="brand-logo" width="113" height="28" />
            <span className="brand-name">Hook Lab</span>
          </a>
          <div className="tabs">
            <div role="tablist" aria-label="Sections" className="tablist" onKeyDown={onTabKey}>
              {TABS.map(({ id, label, Icon }) => (
                <button
                  key={id}
                  ref={(node) => {
                    tabRefs.current[id] = node
                  }}
                  type="button"
                  role="tab"
                  id={`tab-${id}`}
                  aria-selected={tab === id}
                  aria-controls={`panel-${id}`}
                  tabIndex={tab === id ? 0 : -1}
                  className={`tab${tab === id ? ' is-active' : ''}`}
                  data-testid={`tab-${id}`}
                  onClick={() => goTo(id)}
                >
                  <span className="tab-icon">
                    <Icon filled={false} />
                  </span>
                  <span className="tab-label">{label}</span>
                  {id === 'favorites' && (
                    <span className={`tab-badge${favorites.length ? '' : ' is-empty'}`} data-testid="favorites-count" aria-label={`${favorites.length} saved`}>
                      {favorites.length}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      <main id="main" className="site-main">
        {!storagePersistent && (
          <div className="storage-banner" role="status" data-testid="storage-notice">
            <strong>Not saving.</strong> {describeStorageProblem(storageStatus)}
          </div>
        )}
        {TABS.map(({ id, Panel }) => (
          <section key={id} role="tabpanel" id={`panel-${id}`} aria-labelledby={`tab-${id}`} hidden={tab !== id} data-testid={`panel-${id}`} tabIndex={-1}>
            <ErrorBoundary scope="tab">
              <Panel />
            </ErrorBoundary>
          </section>
        ))}
      </main>

      <footer className="site-footer">
        <p>MagMod Hook Lab. Hook and headline ideas for marketers to pick from. Check every claim before it runs.</p>
      </footer>

      <div className="sr-only" aria-live="polite" aria-atomic="true" data-testid="status-live">
        {live.text}
        {live.repeat % 2 === 1 ? REPEAT_MARK : ''}
      </div>
      {toast && (
        <div className="toast" data-testid="toast" key={toast.id} aria-hidden="true">
          {toast.message}
        </div>
      )}
    </AppContext.Provider>
  )
}

export default function App() {
  return (
    <ErrorBoundary scope="app">
      <AppShell />
    </ErrorBoundary>
  )
}
