import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppContext } from './context.js'
import { taxonomy, taxonomyIndex, library, libraryDuplicatesRemoved } from './data/index.js'
import { createStore, STORAGE_KEYS } from './lib/storage.js'
import { hookKey } from './lib/dedupe.js'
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

/** Favorites are stored as full copies, because AI and review hooks exist nowhere else. */
function loadFavorites() {
  const saved = store.getJson(STORAGE_KEYS.favorites, [])
  if (!Array.isArray(saved)) return []
  const seen = new Set()
  return saved.filter((hook) => {
    if (!hook || typeof hook.text !== 'string' || !hook.text.trim()) return false
    const key = hookKey(hook)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function snapshot(hook) {
  return {
    id: `fav-${hookKey(hook).replace(/\s+/g, '-').slice(0, 60)}`,
    text: hook.text,
    source: hook.source || 'library',
    ai: hook.ai === true,
    personas: Array.isArray(hook.personas) ? hook.personas : [],
    angle: hook.angle || '',
    painPoint: hook.painPoint || '',
    format: hook.format || '',
    tone: hook.tone || '',
    product: hook.product || '',
    needsProof: hook.needsProof === true,
    score: typeof hook.score === 'number' ? hook.score : null,
    quote: hook.quote || '',
    theme: hook.theme || '',
    savedAt: Date.now(),
  }
}

export default function App() {
  const [tab, setTab] = useState(tabFromHash)
  const [favorites, setFavorites] = useState(loadFavorites)
  const [apiKey, setApiKey] = useState(() => store.getString(STORAGE_KEYS.apiKey).trim())
  const [storagePersistent, setStoragePersistent] = useState(true)
  const [live, setLive] = useState('')
  const [toast, setToast] = useState(null)
  const toastTimer = useRef(null)
  const tabRefs = useRef({})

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

  useEffect(() => {
    setStoragePersistent(store.setJson(STORAGE_KEYS.favorites, favorites))
  }, [favorites])

  /** Screen reader announcement only. */
  const announce = useCallback((message) => {
    // Clearing first makes sure the same message twice in a row is still read out.
    setLive('')
    window.setTimeout(() => setLive(message), 30)
  }, [])

  /** Announcement plus a short visible confirmation. */
  const flash = useCallback(
    (message) => {
      announce(message)
      setToast({ id: Date.now(), message })
      clearTimeout(toastTimer.current)
      toastTimer.current = setTimeout(() => setToast(null), 2200)
    },
    [announce],
  )

  const favoriteKeys = useMemo(() => new Set(favorites.map((h) => hookKey(h))), [favorites])
  const isFavorite = useCallback((hook) => favoriteKeys.has(hookKey(hook)), [favoriteKeys])
  const toggleFavorite = useCallback(
    (hook) => {
      const key = hookKey(hook)
      const exists = favoriteKeys.has(key)
      setFavorites((current) => (exists ? current.filter((h) => hookKey(h) !== key) : [snapshot(hook), ...current]))
      flash(exists ? 'Removed from favorites.' : 'Added to favorites.')
    },
    [favoriteKeys, flash],
  )
  const clearFavorites = useCallback(() => {
    setFavorites([])
    flash('Favorites cleared.')
  }, [flash])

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

  const saveApiKey = useCallback(
    (value) => {
      const key = String(value || '').trim()
      if (!key) return
      setStoragePersistent(store.setString(STORAGE_KEYS.apiKey, key))
      setApiKey(key)
      flash('API key saved on this device.')
    },
    [flash],
  )
  const removeApiKey = useCallback(() => {
    store.remove(STORAGE_KEYS.apiKey)
    setApiKey('')
    flash('API key removed.')
  }, [flash])

  const context = useMemo(
    () => ({
      taxonomy,
      taxonomyIndex,
      library,
      libraryDuplicatesRemoved,
      favorites,
      isFavorite,
      toggleFavorite,
      clearFavorites,
      copyHook,
      copyAll,
      apiKey,
      saveApiKey,
      removeApiKey,
      storagePersistent,
      announce,
      goTo,
    }),
    [favorites, isFavorite, toggleFavorite, clearFavorites, copyHook, copyAll, apiKey, saveApiKey, removeApiKey, storagePersistent, announce, goTo],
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

  return (
    <AppContext.Provider value={context}>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="site-header">
        <div className="site-header-inner">
          <a className="brand" href="#/generate" onClick={() => goTo('generate')} aria-label="MagMod Hook Lab home">
            <img src={`${import.meta.env.BASE_URL}assets/logos/magmod-primary.svg`} alt="MagMod" className="brand-logo" width="113" height="28" />
            <span className="brand-name">Hook Lab</span>
          </a>
          <nav className="tabs" aria-label="Sections">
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
          </nav>
        </div>
      </header>

      <main id="main" className="site-main">
        {TABS.map(({ id, Panel }) => (
          <section key={id} role="tabpanel" id={`panel-${id}`} aria-labelledby={`tab-${id}`} hidden={tab !== id} data-testid={`panel-${id}`} tabIndex={-1}>
            <Panel />
          </section>
        ))}
      </main>

      <footer className="site-footer">
        <p>MagMod Hook Lab. Hook and headline ideas for marketers to pick from. Check every claim before it runs.</p>
      </footer>

      <div className="sr-only" aria-live="polite" aria-atomic="true" data-testid="status-live">
        {live}
      </div>
      {toast && (
        <div className="toast" data-testid="toast" key={toast.id} aria-hidden="true">
          {toast.message}
        </div>
      )}
    </AppContext.Provider>
  )
}
