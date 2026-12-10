import { useState } from 'react'
import { useApp } from '../context.js'
import HookList from './HookList.jsx'

export default function FavoritesTab() {
  const { favorites, favoritesSkipped, storagePersistent, clearFavorites, goTo } = useApp()
  const [confirming, setConfirming] = useState(false)

  return (
    <div className="page">
      <header className="page-head">
        <p className="eyebrow">Your shortlist</p>
        <h1 className="page-title">Favorites</h1>
        <p className="page-lede" data-testid="favorites-lede">
          {storagePersistent
            ? 'Saved on this device only. Library, AI and review sourced hooks all land here.'
            : "This browser's storage is blocked or full, so changes to favorites will not be saved. Anything you add or remove now is gone when you reload or close the tab. Export to CSV to keep it."}
        </p>
      </header>
      {favoritesSkipped > 0 && (
        <p className="notice notice-info" data-testid="favorites-skipped" role="status">
          {favoritesSkipped} saved {favoritesSkipped === 1 ? 'entry was' : 'entries were'} damaged and could not be shown. The rest of your favorites are below.
        </p>
      )}

      <HookList
        hooks={favorites}
        testId="favorites-list"
        exportName="favorites"
        title="Saved hooks"
        empty={
          <div className="empty" data-testid="favorites-empty">
            <h3>No favorites yet</h3>
            <p>Tap the star on any hook to keep it here.</p>
            <button type="button" className="btn btn-hollow btn-small" onClick={() => goTo('generate')}>
              Go generate some
            </button>
          </div>
        }
      >
        {favorites.length > 0 &&
          (confirming ? (
            <>
              <button
                type="button"
                className="tool-button is-danger"
                data-testid="clear-favorites-confirm"
                onClick={() => {
                  clearFavorites()
                  setConfirming(false)
                }}
              >
                Yes, remove all
              </button>
              <button type="button" className="tool-button" onClick={() => setConfirming(false)}>
                Keep them
              </button>
            </>
          ) : (
            <button type="button" className="tool-button" data-testid="clear-favorites" onClick={() => setConfirming(true)}>
              Clear all
            </button>
          ))}
      </HookList>
    </div>
  )
}
