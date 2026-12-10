import { useState } from 'react'
import { useApp } from '../context.js'
import { checkApiKey, cleanApiKey, looksLikeAnthropicKey, maskKey } from '../lib/storage.js'
import { CLAUDE_MODEL } from '../lib/claude.js'
import { DIMENSIONS } from '../lib/taxonomy.js'

export default function SettingsTab() {
  const { apiKey, apiKeySaved, saveApiKey, removeApiKey, library, taxonomy, favorites, storagePersistent } = useApp()
  const [draft, setDraft] = useState('')
  // { kind: 'info' | 'error', text } or null
  const [warning, setWarning] = useState(null)
  const savedKeyProblem = apiKey ? checkApiKey(apiKey) : null

  const onSave = (event) => {
    event.preventDefault()
    const result = saveApiKey(draft)
    if (!result.ok) {
      // Nothing was saved. The draft stays in the box so the user can see what was pasted.
      setWarning({ kind: 'error', text: result.message })
      return
    }
    const notes = []
    if (!looksLikeAnthropicKey(result.key)) notes.push('Saved, but this does not look like an Anthropic key. They normally start with sk-ant-.')
    if (!result.saved) notes.push('This browser is not saving data for this site, so the key will be forgotten when you reload or close the tab.')
    setWarning(notes.length ? { kind: 'info', text: notes.join(' ') } : null)
    setDraft('')
  }

  // A paste often brings quotation marks, line breaks or odd spaces with it. Take them off as the key goes in.
  const onPaste = (event) => {
    const pasted = event.clipboardData?.getData('text')
    if (typeof pasted !== 'string') return
    event.preventDefault()
    const input = event.currentTarget
    const start = input.selectionStart ?? draft.length
    const end = input.selectionEnd ?? draft.length
    setDraft(`${draft.slice(0, start)}${cleanApiKey(pasted)}${draft.slice(end)}`)
    setWarning(null)
  }

  return (
    <div className="page page-narrow">
      <header className="page-head">
        <p className="eyebrow">Optional</p>
        <h1 className="page-title">Settings</h1>
        <p className="page-lede">The app works fully without a key. A key adds AI generation and review sharpening.</p>
      </header>

      <section className="panel" aria-labelledby="key-heading">
        <h2 id="key-heading" className="panel-title">
          Anthropic API key
        </h2>
        <p className="panel-text" data-testid="api-key-privacy">
          {storagePersistent
            ? 'The key is stored only in localStorage on this device, masked in the UI, and is only ever sent to api.anthropic.com. Remove it at any time with the button below.'
            : 'This browser is not saving new data for this site. A key you add now is kept in this tab only and is forgotten when you reload or close it. It is masked in the UI and is only ever sent to api.anthropic.com.'}
        </p>

        <p className={`key-status${apiKey ? ' has-key' : ''}`} data-testid="api-key-status" role="status">
          {apiKey ? (
            <>
              {apiKeySaved ? 'Key saved: ' : 'Key in use for this tab only, not saved: '}
              <code data-testid="masked-key">{maskKey(apiKey)}</code>
            </>
          ) : (
            'No key saved. AI features are off.'
          )}
        </p>
        {savedKeyProblem && !savedKeyProblem.ok && (
          <p className="notice notice-error" data-testid="api-key-damaged" role="alert">
            The saved key has characters an API key never contains, so it will not be sent to Anthropic. Paste the key again below.
          </p>
        )}

        <form className="key-form" onSubmit={onSave}>
          <label className="control-label" htmlFor="api-key-input">
            {apiKey ? 'Replace key' : 'Paste your key'}
          </label>
          <div className="key-row">
            <input
              id="api-key-input"
              data-testid="api-key-input"
              type="password"
              autoComplete="off"
              spellCheck="false"
              placeholder="sk-ant-..."
              value={draft}
              aria-invalid={warning?.kind === 'error' ? true : undefined}
              aria-describedby={warning ? 'api-key-warning' : undefined}
              onPaste={onPaste}
              onChange={(event) => {
                setDraft(event.target.value)
                setWarning(null)
              }}
            />
            <button type="submit" className="btn btn-reverse btn-small" data-testid="save-key-button">
              Save key
            </button>
          </div>
          {warning && (
            <p className={`notice notice-${warning.kind}`} id="api-key-warning" data-testid="api-key-warning" role={warning.kind === 'error' ? 'alert' : 'status'}>
              {warning.text}
            </p>
          )}
        </form>

        {apiKey && (
          <button
            type="button"
            className="btn btn-hollow btn-small"
            data-testid="remove-key-button"
            onClick={() => {
              removeApiKey()
              setWarning(null)
            }}
          >
            Remove key
          </button>
        )}

        <ul className="fine-print">
          <li>
            Model: <code>{CLAUDE_MODEL}</code>. Requests go straight from this browser to Anthropic and are billed to your key.
          </li>
          <li>If Claude cannot be reached, or the key is rejected, the app says why and falls back to the seed library.</li>
          <li>Each request is sent once and is given about a minute. You can cancel it while it runs.</li>
          <li>Requests opt in to Anthropic's refusal fallback, so a declined request can be answered by a fallback model instead of failing.</li>
          <li>Anyone with access to this browser profile can use a saved key. Remove it on shared computers.</li>
        </ul>
      </section>

      <section className="panel" aria-labelledby="data-heading">
        <h2 id="data-heading" className="panel-title">
          What is loaded
        </h2>
        <dl className="stat-grid" data-testid="data-stats">
          <div>
            <dt>Seed hooks</dt>
            <dd data-testid="stat-library">{library.length}</dd>
          </div>
          {DIMENSIONS.map((dim) => (
            <div key={dim.key}>
              <dt>{dim.plural}</dt>
              <dd>{taxonomy[dim.key].length}</dd>
            </div>
          ))}
          <div>
            <dt>Favorites</dt>
            <dd>{favorites.length}</dd>
          </div>
        </dl>
        <p className="panel-text muted">Hooks and filters are read from src/data/hooks.json and src/data/taxonomy.json when the app is built.</p>
      </section>
    </div>
  )
}
