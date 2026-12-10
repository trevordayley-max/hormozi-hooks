import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../context.js'
import { countActive, emptyFilters } from '../lib/taxonomy.js'
import { clampCount, countMatches, sortHooks } from '../lib/generator.js'
import { generateHooks, CLAUDE_MODEL } from '../lib/claude.js'
import { hookKey } from '../lib/dedupe.js'
import FilterPanel from './FilterPanel.jsx'
import HookList from './HookList.jsx'
import { IconRefresh, IconSpark } from './icons.jsx'

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export default function GenerateTab() {
  const { taxonomy, library, apiKey, announce, goTo } = useApp()
  const [filters, setFilters] = useState(emptyFilters)
  const [count, setCount] = useState(10)
  const [source, setSource] = useState('library')
  const [results, setResults] = useState([])
  const [meta, setMeta] = useState(null)
  const [loading, setLoading] = useState(false)
  const [sort, setSort] = useState('default')
  const runId = useRef(0)
  const resultsRef = useRef(null)

  const hasKey = Boolean(apiKey)
  // Without a key there is nothing to send, so the choice quietly returns to the library.
  useEffect(() => {
    if (!hasKey && source === 'ai') setSource('library')
  }, [hasKey, source])

  const matches = useMemo(() => countMatches(library, filters), [library, filters])
  const activeCount = countActive(filters)
  const shown = useMemo(() => sortHooks(results, sort), [results, sort])

  const run = async () => {
    if (loading || library.length === 0) return
    const id = (runId.current += 1)
    setLoading(true)
    announce(source === 'ai' ? 'Asking Claude for hooks.' : 'Generating hooks.')
    // Regenerate should feel fresh: whatever is on screen goes to the back of the queue.
    const avoidKeys = new Set(results.map((h) => hookKey(h)))
    const result = await generateHooks({ source, apiKey, hooks: library, taxonomy, filters, count, avoidKeys, existing: source === 'ai' ? results : [] })
    if (id !== runId.current) return
    setResults(result.hooks)
    setMeta(result)
    setLoading(false)
    const summary = result.fellBack ? `${result.notice.text} ` : ''
    announce(`${summary}${plural(result.hooks.length, 'hook')} ready.`)
    // On a phone the results sit below the controls, so bring them into view.
    if (window.matchMedia('(max-width: 880px)').matches) {
      window.requestAnimationFrame(() => resultsRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
    }
  }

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
            onSubmit={(event) => {
              event.preventDefault()
              run()
            }}
          >
            <div className="control control-quantity">
              <label htmlFor="quantity-slider" className="control-label">
                How many
                <output className="quantity-value" data-testid="quantity-value" htmlFor="quantity-slider">
                  {count}
                </output>
              </label>
              <input
                id="quantity-slider"
                data-testid="quantity-slider"
                className="slider"
                type="range"
                min="1"
                max="50"
                step="1"
                value={count}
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
              <div className="segmented" role="radiogroup" aria-label="Where hooks come from">
                <button type="button" role="radio" aria-checked={source === 'library'} className={`segment${source === 'library' ? ' is-on' : ''}`} data-testid="source-library" onClick={() => setSource('library')}>
                  Library
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={source === 'ai'}
                  className={`segment${source === 'ai' ? ' is-on' : ''}`}
                  data-testid="source-ai"
                  disabled={!hasKey}
                  title={hasKey ? `Write new hooks with Claude (${CLAUDE_MODEL})` : 'Add an API key in Settings to use AI'}
                  onClick={() => setSource('ai')}
                >
                  AI
                </button>
              </div>
              {!hasKey && (
                <p className="control-hint" data-testid="ai-hint">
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
              <p className="match-count" data-testid="match-count" aria-live="polite">
                <strong data-testid="match-count-number">{matches}</strong> of {library.length} library {library.length === 1 ? 'hook matches' : 'hooks match'}
                {activeCount === 0 ? ' (no filters)' : ''}
                {source === 'ai' ? '. Claude writes new lines in that style.' : matches < count && library.length > 0 && activeCount > 0 ? '. Near matches will fill the rest.' : '.'}
              </p>
            </div>
          </form>

          <div ref={resultsRef} className="results-anchor" />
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
                  <h3>{source === 'ai' ? 'Claude is writing...' : 'Drawing hooks...'}</h3>
                  <p>This usually takes a few seconds.</p>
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
