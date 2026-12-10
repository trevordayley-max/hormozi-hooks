import { useId, useState } from 'react'
import { DIMENSIONS, countActive, emptyFilters, toggleFilter } from '../lib/taxonomy.js'
import { useApp } from '../context.js'
import { IconChevron, IconFilter } from './icons.jsx'

const isDesktop = () => typeof window !== 'undefined' && window.matchMedia('(min-width: 881px)').matches

/**
 * The five filter groups. Every option comes from taxonomy.json at runtime.
 * On small screens the whole panel collapses behind one button.
 */
export default function FilterPanel({ filters, onChange, summary = null }) {
  const { taxonomy } = useApp()
  const baseId = useId()
  const [open, setOpen] = useState(false)
  const [openGroups, setOpenGroups] = useState(() => new Set(isDesktop() ? DIMENSIONS.map((d) => d.key) : [DIMENSIONS[0].key]))
  const active = countActive(filters)

  const toggleGroup = (key) =>
    setOpenGroups((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  return (
    <aside className={`filters${open ? ' is-open' : ''}`} aria-label="Filters">
      <button
        type="button"
        className="filters-toggle"
        data-testid="filters-toggle"
        aria-expanded={open}
        aria-controls={`${baseId}-body`}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="filters-toggle-label">
          <IconFilter />
          Filters
          {active > 0 && <span className="count-pill" data-testid="filters-active-count">{active}</span>}
        </span>
        <IconChevron />
      </button>

      <div className="filters-body" id={`${baseId}-body`} data-testid="filters-panel">
        <div className="filters-head">
          <h2 className="filters-title">Filters</h2>
          <button type="button" className="link-button" data-testid="filters-clear" disabled={active === 0} onClick={() => onChange(emptyFilters())}>
            Clear all{active > 0 ? ` (${active})` : ''}
          </button>
        </div>
        {summary}

        {DIMENSIONS.map((dim) => {
          const entries = taxonomy[dim.key] || []
          const selected = filters[dim.key] || []
          const expanded = openGroups.has(dim.key)
          const groupId = `${baseId}-${dim.key}`
          return (
            <section className="filter-group" key={dim.key} data-testid={`filter-group-${dim.key}`}>
              <h3 className="filter-group-heading">
                <button type="button" className="filter-group-toggle" aria-expanded={expanded} aria-controls={groupId} data-testid={`filter-group-toggle-${dim.key}`} onClick={() => toggleGroup(dim.key)}>
                  <span>
                    {dim.label}
                    <span className="filter-group-state">{selected.length === 0 ? 'Any' : `${selected.length} selected`}</span>
                  </span>
                  <IconChevron />
                </button>
              </h3>
              <div className="chips" id={groupId} hidden={!expanded} role="group" aria-label={dim.plural}>
                {entries.length === 0 && <p className="muted small">No options in the taxonomy yet.</p>}
                {entries.map((entry) => {
                  const on = selected.includes(entry.id)
                  return (
                    <button
                      type="button"
                      key={entry.id}
                      className={`chip${on ? ' is-on' : ''}`}
                      aria-pressed={on}
                      title={entry.description || undefined}
                      data-testid={`filter-${dim.key}-${entry.id}`}
                      onClick={() => onChange(toggleFilter(filters, dim.key, entry.id))}
                    >
                      {entry.label}
                    </button>
                  )
                })}
              </div>
            </section>
          )
        })}
      </div>
    </aside>
  )
}
