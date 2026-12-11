import { useLayoutEffect, useRef } from 'react'
import { useApp } from '../context.js'
import { exportFilename, hooksToCsv, downloadCsv } from '../lib/exportHooks.js'
import { focusIndexAfterRemoval } from '../lib/roving.js'
import HookCard from './HookCard.jsx'
import { IconCopy, IconDownload } from './icons.jsx'

/**
 * A list of hook cards with its toolbar: count, copy all and CSV export.
 * `allHooks` is what the toolbar acts on when the list itself is only showing a page of it.
 */
export default function HookList({ hooks, allHooks = hooks, testId, exportName, title, children = null, empty = null, footer = null }) {
  const { taxonomyIndex, copyAll, announce } = useApp()
  const titleRef = useRef(null)
  const listRef = useRef(null)
  // The card whose star was just pressed. If that press removes the card from this list (as it
  // does on Favorites), the keyboard focus would be left on nothing, so it is moved on purpose.
  const pressed = useRef(null)
  const keyOf = (hook, i) => hook.id ?? `${i}-${hook.text}`

  useLayoutEffect(() => {
    const last = pressed.current
    if (!last) return
    pressed.current = null
    if (Date.now() - last.at > 2000) return
    if (hooks.some((hook, i) => keyOf(hook, i) === last.key)) return
    // Only step in when the focus really was lost. If the user has already moved on, leave it be.
    const focused = document.activeElement
    if (focused && focused !== document.body && document.contains(focused)) return
    const next = focusIndexAfterRemoval(last.index, hooks.length)
    const card = next >= 0 ? listRef.current?.querySelectorAll(':scope > [data-testid="hook-card"]')[next] : null
    const target = card?.querySelector('[data-testid="favorite-button"]') || titleRef.current
    target?.focus()
  }, [hooks])

  const onExport = () => {
    if (allHooks.length === 0) return
    downloadCsv(exportFilename(exportName), hooksToCsv(allHooks, taxonomyIndex))
    announce(`Exported ${allHooks.length} ${allHooks.length === 1 ? 'hook' : 'hooks'} to CSV.`)
  }

  return (
    <section className="hook-list-section" aria-label={title}>
      <div className="list-toolbar">
        <h2 className="list-title" ref={titleRef} tabIndex={-1}>
          {title}
          <span className="list-count" data-testid={`${testId}-count`}>
            {allHooks.length}
          </span>
        </h2>
        <div className="list-actions">
          {children}
          <button type="button" className="tool-button" data-testid="copy-all-button" disabled={allHooks.length === 0} onClick={() => copyAll(allHooks)}>
            <IconCopy />
            Copy all
          </button>
          <button type="button" className="tool-button" data-testid="export-csv-button" disabled={allHooks.length === 0} onClick={onExport}>
            <IconDownload />
            Export CSV
          </button>
        </div>
      </div>
      {hooks.length === 0 ? (
        empty
      ) : (
        <ol className="hook-list" data-testid={testId} ref={listRef}>
          {hooks.map((hook, i) => (
            <HookCard
              key={keyOf(hook, i)}
              hook={hook}
              number={i + 1}
              onBeforeToggle={() => {
                pressed.current = { key: keyOf(hook, i), index: i, at: Date.now() }
              }}
            />
          ))}
        </ol>
      )}
      {footer}
    </section>
  )
}
