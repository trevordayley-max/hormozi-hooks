import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../context.js'
import { DIMENSIONS, countActive, emptyFilters } from '../lib/taxonomy.js'
import { clampCount, countMatches, sortHooks } from '../lib/generator.js'
import { generateHooks, waitLimitMs, CLAUDE_MODEL } from '../lib/claude.js'
import { hookKey } from '../lib/dedupe.js'
import FilterPanel from './FilterPanel.jsx'
import HookList from './HookList.jsx'
import AiWait, { useElapsed } from './AiWait.jsx'
import { IconRefresh, IconSpark } from './icons.jsx'

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** One string per filter selection, the same whatever order the chips were pressed in. */
const filtersKey = (filters) => DIMENSIONS.map((dim) => [...(filters?.[dim.key] || [])].sort().join(',')).join('|')

export default function GenerateTab() {
  const { taxonomy, library, apiKey, announce, goTo } = useApp()
  const [filters, setFilters] = useState(emptyFilters)
  const [count, setCount] = useState(10)
  const [source, setSource] = useState('library')
  const [results, setResults] = useState([])
  const [meta, setMeta] = useState(null)
  const [loading, setLoading] = useState(false)
  // What the request in flight is: null, or { source, limitMs }.
  const [pending, setPending] = useState(null)
  // The filters the hooks on screen were drawn with.
  const [drawnWith, setDrawnWith] = useState(null)
  const [sort, setSort] = useState('default')
  const runId = useRef(0)
  const abortRef = useRef(null)
  const resultsRef = useRef(null)

  const hasKey = Boolean(apiKey)
  // Without a key there is nothing to send, so the choice quietly returns to the library.
  useEffect(() => {
    if (!hasKey && source === 'ai') setSource('library')
  }, [hasKey, source])

  // Leaving the page with a request in flight stops it.
  useEffect(() => () => abortRef.current?.abort(), [])

  const matches = useMemo(() => countMatches(library, filters), [library, filters])
  const activeCount = countActive(filters)
  const shown = useMemo(() => sortHooks(results, sort), [results, sort])
  const waitingOnClaude = loading && pending?.source === 'ai'
  const elapsed = useElapsed(waitingOnClaude)
  const stale = !loading && results.length > 0 && drawnWith !== null && drawnWith !== filtersKey(filters)

  const run = async () => {
    if (loading || library.length === 0) return
    const id = (runId.current += 1)
    const usedFilters = filters
    const controller = source === 'ai' ? new AbortController() : null
    const limitMs = waitLimitMs(count)
    abortRef.current = controller
    setLoading(true)
    setPending({ source, limitMs })
    announce(source === 'ai' ? `Asking Claude for hooks. This can take up to ${Math.round(limitMs / 1000)} seconds. Cancel is next to the Generate button.` : 'Generating hooks.')
    // Regenerate should feel fresh: whatever is on screen goes to the back of the queue.
    const avoidKeys = new Set(results.map((h) => hookKey(h)))
    const result = await generateHooks({
      source,
      apiKey,
      hooks: library,
      taxonomy,
      filters: usedFilters,
      count,
      avoidKeys,
      existing: source === 'ai' ? results : [],
      signal: controller?.signal,
      timeoutMs: limitMs,
    })
    if (id !== runId.current) return
    abortRef.current = null
    setResults(result.hooks)
    setMeta(result)
    setDrawnWith(filtersKey(usedFilters))
    setLoading(false)
    setPending(null)
    const summary = result.fellBack ? `${result.notice.text} ` : ''
    announce(`${summary}${plural(result.hooks.length, 'hook')} ready.`)
    // On a phone the results sit below the controls, so bring them into view.
    if (window.matchMedia('(max-width: 880px)').matches) {
      window.requestAnimationFrame(() => resultsRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
    }
  }

  const cancel = () => abortRef.current?.abort()

  const nearNote =
    meta && meta.nearUsed > 0
      ? meta.usedSource === 'ai'
        ? `${plural(meta.nearUsed, 'near match', 'near matches')} from the library ${meta.nearUsed === 1 ? 'was' : 'were'} added.`
        : `${meta.exactUsed === 0 ? 'No hooks' : `Only ${plural(meta.exactUsed, 'hook')}`} matched every filter, so ${plural(meta.nearUsed, 'near match', 'near matches')} ${meta.nearUsed === 1 ? 'was' : 'were'} added. Each one is marked.`
      : ''

  return (
    <div className="page">
      <header className="page-head">
        <p className="eyebrow">Hook ideas, not finished ads</p>
        <h1 className="page-title">Generate hooks</h1>
        <p className="page-lede">Pick who you are talking to and what you want to say. Leave a filter on Any to keep it open.</p>
      </header>

      <div className="workbench">
        <FilterPanel filters={filters} onChange={setFilters} />

        <div className="workbench-main">
          <form
            className="controls"
            aria-label="Generate controls"
            data-skip-target
            tabIndex={-1}
            onSubmit={(event) => {
              event.preventDefault()
              run()
            }}
          >
            <div className="control control-quantity">
              <div className="control-label-row">
                <label htmlFor="quantity-slider" className="control-label">
                  How many
                </label>
                {/* The slider says its own value to a screen reader, so this copy is for the eye only. */}
                <span className="quantity-value" data-testid="quantity-value" aria-hidden="true">
                  {count}
                </span>
              </div>
              <input
                id="quantity-slider"
                data-testid="quantity-slider"
                className="slider"
                type="range"
                min="1"
                max="50"
                step="1"
                value={count}
                aria-valuetext={plural(count, 'hook')}
                style={{ '--fill': `${((count - 1) / 49) * 100}%` }}
                onChange={(event) => setCount(clampCount(event.target.value))}
              />
              <div className="slider-scale" aria-hidden="true">
                <span>1</span>
                <span>50</span>
              </div>
            </div>

            <fieldset className="control control-source">
              <legend className="control-label">Source</legend>
              <div className="segmented">
                <label className={`segment${source === 'library' ? ' is-on' : ''}`}>
                  <input type="radio" className="segment-input" name="hook-source" value="library" data-testid="source-library" checked={source === 'library'} onChange={() => setSource('library')} />
                  <span className="segment-text">Library</span>
                </label>
                <label className={`segment${source === 'ai' ? ' is-on' : ''}${hasKey ? '' : ' is-disabled'}`} title={hasKey ? `Write new hooks with Claude (${CLAUDE_MODEL})` : 'Add an API key in Settings to use AI'}>
                  <input
                    type="radio"
                    className="segment-input"
                    name="hook-source"
                    value="ai"
                    data-testid="source-ai"
                    checked={source === 'ai'}
                    disabled={!hasKey}
                    aria-describedby={hasKey ? undefined : 'ai-hint'}
                    onChange={() => setSource('ai')}
                  />
                  <span className="segment-text">AI</span>
                </label>
              </div>
              {!hasKey && (
                <p className="control-hint" id="ai-hint" data-testid="ai-hint">
                  AI needs an Anthropic API key.{' '}
                  <button type="button" className="link-button" onClick={() => goTo('settings')}>
                    Add one in Settings
                  </button>
                </p>
              )}
            </fieldset>

            <div className="control control-go">
              <button type="submit" className="btn btn-primary go-button" data-testid="generate-button" disabled={loading || library.length === 0} aria-busy={loading}>
                <IconSpark />
                {loading ? 'Generating...' : source === 'ai' ? 'Generate with AI' : 'Generate'}
              </button>
              {waitingOnClaude && <AiWait elapsed={elapsed} limitMs={pending.limitMs} onCancel={cancel} giveUpNote="and uses the seed library." />}
              <p className="match-count" data-testid="match-count" aria-live="polite">
                <strong data-testid="match-count-number">{matches}</strong> of {library.length} library {library.length === 1 ? 'hook matches' : 'hooks match'}
                {activeCount === 0 ? ' (no filters)' : ''}
                {source === 'ai' ? '. Claude writes new lines in that style.' : matches < count && library.length > 0 && activeCount > 0 ? '. Near matches will fill the rest.' : '.'}
              </p>
            </div>
          </form>

          <div ref={resultsRef} className="results-anchor" />
          {stale && (
            <p className="notice notice-info stale-note" data-testid="stale-note" role="status">
              <span>You changed the filters after these hooks were drawn, so they may not match what is selected now.</span>{' '}
              <button type="button" className="link-button" data-testid="stale-regenerate" onClick={run}>
                Regenerate with the current filters
              </button>
            </p>
          )}
          {meta?.notice && (
            <p className={`notice notice-${meta.notice.kind}`} data-testid="generate-notice" role={meta.notice.kind === 'error' ? 'alert' : 'status'}>
              {meta.notice.text}
            </p>
          )}
          {nearNote && (
            <p className="notice notice-info" data-testid="near-match-note">
              {nearNote}
            </p>
          )}
          {meta && meta.duplicatesRemoved > 0 && (
            <p className="notice notice-quiet" data-testid="dedupe-note">
              {plural(meta.duplicatesRemoved, 'duplicate')} removed.
            </p>
          )}
          {meta && meta.shortBy > 0 && (
            <p className="notice notice-info" data-testid="short-note">
              You asked for {meta.requested}. The library only has {plural(meta.hooks.length, 'different hook')} to offer{hasKey ? '. Try the AI source for more.' : '.'}
            </p>
          )}

          <HookList
            hooks={shown}
            testId="results-list"
            exportName="results"
            title="Results"
            empty={
              library.length === 0 ? (
                <div className="empty" data-testid="results-empty">
                  <h3>The seed library is empty</h3>
                  <p>Add hooks to src/data/hooks.json, or add an API key in Settings and generate with AI.</p>
                </div>
              ) : loading ? (
                <div className="empty" data-testid="results-loading">
                  <h3>{pending?.source === 'ai' ? 'Claude is writing...' : 'Drawing hooks...'}</h3>
                  <p>{pending?.source === 'ai' ? 'This usually takes under half a minute. You can cancel next to the Generate button.' : 'This usually takes a few seconds.'}</p>
                </div>
              ) : (
                <div className="empty" data-testid="results-empty">
                  <h3>Nothing generated yet</h3>
                  <p>Set the filters and the quantity, then press Generate. Every draw is shuffled, so you can keep pulling fresh sets.</p>
                </div>
              )
            }
          >
            {results.length > 0 && (
              <>
                <label className="sort-control">
                  <span className="sr-only">Sort results</span>
                  <select data-testid="sort-select" value={sort} onChange={(event) => setSort(event.target.value)}>
                    <option value="default">As drawn</option>
                    <option value="score">Top score</option>
                    <option value="az">A to Z</option>
                  </select>
                </label>
                <button type="button" className="tool-button" data-testid="regenerate-button" disabled={loading} onClick={run}>
                  <IconRefresh />
                  Regenerate
                </button>
              </>
            )}
          </HookList>
        </div>
      </div>
    </div>
  )
}
