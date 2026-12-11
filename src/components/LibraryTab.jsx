import { useEffect, useMemo, useState } from 'react'
import { useApp } from '../context.js'
import { emptyFilters, matchesFilters, countActive, DIMENSIONS, hookValues, labelFor } from '../lib/taxonomy.js'
import { sortHooks } from '../lib/generator.js'
import { normalizeText } from '../lib/text.js'
import FilterPanel from './FilterPanel.jsx'
import HookList from './HookList.jsx'

const PAGE = 40

export default function LibraryTab() {
  const { library, libraryDuplicatesRemoved, taxonomyIndex } = useApp()
  const [filters, setFilters] = useState(emptyFilters)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('score')
  const [limit, setLimit] = useState(PAGE)

  // Search looks at the line itself and at every label on it, so "wedding" or "testimonial" both work.
  const searchable = useMemo(
    () =>
      library.map((hook) => {
        const labels = DIMENSIONS.flatMap((dim) => hookValues(hook, dim).map((id) => labelFor(taxonomyIndex, dim.key, id)))
        return { hook, haystack: normalizeText([hook.text, hook.product, ...labels].join(' ')) }
      }),
    [library, taxonomyIndex],
  )

  const filtered = useMemo(() => {
    const words = normalizeText(query).split(' ').filter(Boolean)
    const list = searchable.filter(({ hook, haystack }) => matchesFilters(hook, filters) && words.every((w) => haystack.includes(w))).map((x) => x.hook)
    return sortHooks(list, sort)
  }, [searchable, filters, query, sort])

  useEffect(() => setLimit(PAGE), [filters, query, sort])

  const visible = filtered.slice(0, limit)
  const narrowed = countActive(filters) > 0 || query.trim() !== ''

  return (
    <div className="page">
      <header className="page-head">
        <p className="eyebrow">The seed library</p>
        <h1 className="page-title">Browse every hook</h1>
        <p className="page-lede">
          {library.length} seed {library.length === 1 ? 'hook' : 'hooks'}, tagged by persona, angle, pain point, format and tone.
          {libraryDuplicatesRemoved > 0 && (
            <span data-testid="library-dedupe-note">
              {' '}
              {libraryDuplicatesRemoved} duplicate {libraryDuplicatesRemoved === 1 ? 'line was' : 'lines were'} removed on load.
            </span>
          )}
        </p>
      </header>

      <div className="workbench">
        <FilterPanel filters={filters} onChange={setFilters} />
        <div className="workbench-main" data-skip-target tabIndex={-1} role="group" aria-label="Search and results">
          <div className="search-row">
            <label className="search-field">
              <span className="control-label">Search</span>
              <input type="search" data-testid="library-search" value={query} placeholder="Try: reception, gel, testimonial" onChange={(event) => setQuery(event.target.value)} />
            </label>
            <p className="match-count" data-testid="library-count" aria-live="polite">
              <strong>{filtered.length}</strong> of {library.length} {library.length === 1 ? 'hook' : 'hooks'}
            </p>
          </div>

          <HookList
            hooks={visible}
            allHooks={filtered}
            testId="library-list"
            exportName="library"
            title="Library"
            empty={
              <div className="empty" data-testid="library-empty">
                <h3>{library.length === 0 ? 'The seed library is empty' : 'No hooks match'}</h3>
                <p>{library.length === 0 ? 'Add hooks to src/data/hooks.json.' : 'Loosen a filter or clear the search.'}</p>
                {narrowed && (
                  <button
                    type="button"
                    className="btn btn-hollow btn-small"
                    onClick={() => {
                      setFilters(emptyFilters())
                      setQuery('')
                    }}
                  >
                    Clear search and filters
                  </button>
                )}
              </div>
            }
            footer={
              filtered.length > visible.length ? (
                <div className="list-footer">
                  <button type="button" className="btn btn-hollow btn-small" data-testid="show-more-button" onClick={() => setLimit((n) => n + PAGE)}>
                    Show {Math.min(PAGE, filtered.length - visible.length)} more
                  </button>
                  <span className="muted small">
                    Showing {visible.length} of {filtered.length}
                  </span>
                </div>
              ) : null
            }
          >
            <label className="sort-control">
              <span className="sr-only">Sort library</span>
              <select data-testid="library-sort" value={sort} onChange={(event) => setSort(event.target.value)}>
                <option value="score">Top score</option>
                <option value="az">A to Z</option>
                <option value="default">Library order</option>
              </select>
            </label>
          </HookList>
        </div>
      </div>
    </div>
  )
}
