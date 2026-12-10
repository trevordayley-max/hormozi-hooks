import { useApp } from '../context.js'
import { exportFilename, hooksToCsv, downloadCsv } from '../lib/exportHooks.js'
import HookCard from './HookCard.jsx'
import { IconCopy, IconDownload } from './icons.jsx'

/**
 * A list of hook cards with its toolbar: count, copy all and CSV export.
 * `allHooks` is what the toolbar acts on when the list itself is only showing a page of it.
 */
export default function HookList({ hooks, allHooks = hooks, testId, exportName, title, children = null, empty = null, footer = null }) {
  const { taxonomyIndex, copyAll, announce } = useApp()

  const onExport = () => {
    if (allHooks.length === 0) return
    downloadCsv(exportFilename(exportName), hooksToCsv(allHooks, taxonomyIndex))
    announce(`Exported ${allHooks.length} ${allHooks.length === 1 ? 'hook' : 'hooks'} to CSV.`)
  }

  return (
    <section className="hook-list-section" aria-label={title}>
      <div className="list-toolbar">
        <h2 className="list-title">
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
        <ol className="hook-list" data-testid={testId}>
          {hooks.map((hook, i) => (
            <HookCard key={hook.id ?? `${i}-${hook.text}`} hook={hook} number={i + 1} />
          ))}
        </ol>
      )}
      {footer}
    </section>
  )
}
