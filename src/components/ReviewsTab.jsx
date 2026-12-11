import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../context.js'
import { tableFromFile, IngestError, MAX_FILE_BYTES, TOO_LARGE_MESSAGE } from '../lib/ingest.js'
import { detectColumns, extractReviews, mineReviewsAsync, buildReviewHooks, quotesForSharpening, MAX_REVIEW_CHARS, REVIEW_HOOK_BAR } from '../lib/reviews.js'
import { sharpenWithClaude, describeClaudeError, WAIT_LIMIT_MS } from '../lib/claude.js'
import { dedupeHooks } from '../lib/dedupe.js'
import { labelFor } from '../lib/taxonomy.js'
import HookList from './HookList.jsx'
import AiWait, { useElapsed } from './AiWait.jsx'
import { IconSpark, IconUpload } from './icons.jsx'

const SAMPLES = {
  csv: { path: 'samples/sample-reviews.csv', name: 'sample-reviews.csv' },
  xlsx: { path: 'samples/sample-reviews.xlsx', name: 'sample-reviews.xlsx' },
}
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
const THEMES_SHOWN = 10
const clip = (text, max = 160) => (text.length > max ? `${text.slice(0, max).trimEnd()}...` : text)
const NO_MAPPING = { text: -1, rating: -1, product: -1, extraText: [], consColumn: -1 }
const SKIP_REASONS = { empty: 'empty', 'no review text': 'no review text', 'different columns': 'its columns differ' }
const listNames = (names) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)
const carriesFiles = (event) => Array.from(event.dataTransfer?.types || []).includes('Files')

export default function ReviewsTab() {
  const { taxonomy, taxonomyIndex, library, apiKey, announce, goTo } = useApp()
  const [file, setFile] = useState(null) // { name, table, sample }
  const [mapping, setMapping] = useState(NO_MAPPING)
  const [fileNote, setFileNote] = useState('')
  const rootRef = useRef(null)
  const [detected, setDetected] = useState(null)
  const [busy, setBusy] = useState('') // '', 'reading', 'mining'
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const [extracted, setExtracted] = useState(null)
  const [mined, setMined] = useState(null)
  const [includeComplaints, setIncludeComplaints] = useState(false)
  const [sharpened, setSharpened] = useState([])
  const [sharpening, setSharpening] = useState(false)
  const sharpenAbort = useRef(null)
  const sharpenButton = useRef(null)
  const sharpenElapsed = useElapsed(sharpening)
  const [sharpenNotice, setSharpenNotice] = useState(null)
  const [dragging, setDragging] = useState(false)
  const [allThemes, setAllThemes] = useState(false)
  const inputRef = useRef(null)
  const loadId = useRef(0)

  const reset = () => {
    loadId.current += 1
    setFile(null)
    setMapping(NO_MAPPING)
    setFileNote('')
    setDetected(null)
    setBusy('')
    setError('')
    setExtracted(null)
    setMined(null)
    setSharpened([])
    setSharpenNotice(null)
    if (inputRef.current) inputRef.current.value = ''
  }

  const load = async (name, getBytes, { sample = false } = {}) => {
    reset()
    const id = loadId.current
    setBusy('reading')
    announce(`Reading ${name}.`)
    try {
      const bytes = new Uint8Array(await getBytes())
      const table = await tableFromFile({ name, bytes })
      if (id !== loadId.current) return
      const found = detectColumns(table.headers, table.rows)
      setFile({ name, table, sample })
      setDetected(found)
      setMapping({ text: found.text, rating: found.rating, product: found.product, extraText: found.extraText || [], consColumn: found.consColumn ?? -1 })
      if (found.text < 0) {
        setBusy('')
        setError(found.error)
        announce(found.error)
      }
    } catch (problem) {
      if (id !== loadId.current) return
      const message = problem instanceof IngestError ? problem.message : 'This file could not be read. Upload a CSV or XLSX export of your reviews.'
      setBusy('')
      setError(message)
      announce(message)
    }
  }

  const loadSample = (kind) =>
    load(
      SAMPLES[kind].name,
      async () => {
        const response = await fetch(`${import.meta.env.BASE_URL}${SAMPLES[kind].path}`)
        if (!response.ok) throw new IngestError('The sample file could not be loaded.')
        return response.arrayBuffer()
      },
      { sample: true },
    )

  const onFiles = (files) => {
    const picked = files && files[0]
    if (!picked) return
    const extra = files.length - 1
    const note = extra > 0 ? `Only one file is read at a time. ${picked.name} was read and ${plural(extra, 'other file')} ${extra === 1 ? 'was' : 'were'} ignored.` : ''
    // The size is known before a single byte is read, so a file that is too large is never loaded into memory.
    if (typeof picked.size === 'number' && picked.size > MAX_FILE_BYTES) {
      reset()
      setFileNote(note)
      setError(TOO_LARGE_MESSAGE)
      announce(TOO_LARGE_MESSAGE)
      return
    }
    load(picked.name, () => picked.arrayBuffer())
    setFileNote(note)
    if (note) announce(note)
  }
  const onFilesRef = useRef(onFiles)
  onFilesRef.current = onFiles

  // A file dropped beside the dropzone must never make the browser leave the app. While this tab is
  // open the whole page takes the drop; on the other tabs the drop is simply swallowed.
  useEffect(() => {
    const onDragOver = (event) => {
      if (carriesFiles(event)) event.preventDefault()
    }
    const onDrop = (event) => {
      if (!carriesFiles(event)) return
      const handled = event.defaultPrevented
      event.preventDefault()
      if (handled) return
      const visible = rootRef.current && !rootRef.current.closest('[hidden]')
      if (visible) onFilesRef.current(event.dataTransfer.files)
      else announce('Files are read on the Reviews tab. Open it and drop the file there.')
    }
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('drop', onDrop)
    }
  }, [announce])

  // Mine whenever the file or the chosen columns change.
  useEffect(() => {
    if (!file || mapping.text < 0) return undefined
    let cancelled = false
    const result = extractReviews(file.table, mapping)
    setExtracted(result)
    setSharpened([])
    setSharpenNotice(null)
    if (result.reviews.length === 0) {
      setMined(null)
      setBusy('')
      setError('The selected column has no text in it. Pick a different column.')
      return undefined
    }
    setError('')
    setBusy('mining')
    setProgress(0)
    mineReviewsAsync(result.reviews, taxonomy, { onProgress: (p) => !cancelled && setProgress(p) }).then((output) => {
      if (cancelled) return
      setMined(output)
      setBusy('')
      announce(`Found ${plural(output.themes.length, 'theme')} in ${plural(output.stats.reviews, 'review')}.`)
    })
    return () => {
      cancelled = true
    }
  }, [file, mapping, taxonomy, announce])

  const offline = useMemo(
    () => (mined ? buildReviewHooks(mined, taxonomy, { includeComplaints, against: library }) : { hooks: [], duplicatesRemoved: 0, skippedThemes: 0, belowBar: 0, neverClaimSkipped: 0, customerWords: 0, themeLines: 0 }),
    [mined, taxonomy, includeComplaints, library],
  )
  const hooks = useMemo(() => {
    if (sharpened.length === 0) return offline.hooks
    return [...sharpened, ...dedupeHooks(offline.hooks, { against: sharpened }).hooks]
  }, [offline, sharpened])

  const sharpen = async () => {
    if (!mined || sharpening) return
    setSharpening(true)
    setSharpenNotice(null)
    const controller = new AbortController()
    sharpenAbort.current = controller
    announce(`Asking Claude to sharpen the review hooks. This can take up to ${Math.round(WAIT_LIMIT_MS / 1000)} seconds. Cancel is next to the Sharpen button.`)
    try {
      const quotes = quotesForSharpening(mined)
      const result = await sharpenWithClaude({ apiKey, taxonomy, quotes, reviews: mined.reviews, count: Math.min(16, quotes.length), against: library, signal: controller.signal })
      setSharpened(result.hooks)
      // The summary counts what was added, what was left out and why, and what was corrected.
      const text = result.summary
      setSharpenNotice({ kind: 'info', text })
      announce(text)
    } catch (problem) {
      const text = `${describeClaudeError(problem)} Your offline review hooks are unchanged.`
      // Cancelling is the user's own choice, so it reads as a note and not as an error.
      setSharpenNotice({ kind: problem?.kind === 'cancelled' ? 'info' : 'error', text })
      announce(text)
    } finally {
      sharpenAbort.current = null
      setSharpening(false)
    }
  }

  const table = file?.table
  const previewCells = useMemo(() => {
    if (!table || mapping.text < 0) return []
    const cells = []
    for (const row of table.rows) {
      const cell = String(row[mapping.text] ?? '').trim()
      if (cell) cells.push(cell)
      if (cells.length === 3) break
    }
    return cells
  }, [table, mapping.text])

  const columnOptions = table ? table.headers.map((header, index) => ({ index, label: header || `Column ${index + 1}` })) : []
  const setColumn = (field) => (event) => {
    const value = Number(event.target.value)
    setMapping((current) => {
      if (field !== 'text') return { ...current, [field]: value }
      // The second text column (a Pros and Cons pair) only goes with the column that was detected.
      const paired = detected && value === detected.text
      return { ...current, text: value, extraText: paired ? detected.extraText || [] : [], consColumn: paired ? detected.consColumn ?? -1 : -1 }
    })
  }
  const extraNames = table ? (mapping.extraText || []).filter((i) => i !== mapping.text && table.headers[i] !== undefined).map((i) => table.headers[i]) : []
  const titleRows = table?.titleRows || []
  const sheetsUsed = table?.sheetsUsed || []
  const sheetsSkipped = table?.sheetsSkipped || []
  const fileWarnings = table?.warnings || []

  return (
    <div className="page" ref={rootRef}>
      <header className="page-head">
        <p className="eyebrow">Voice of customer</p>
        <h1 className="page-title">Mine your reviews</h1>
        <p className="page-lede">Upload a CSV or XLSX of customer reviews. The app finds the review column, pulls out themes and quotable lines, and turns them into hooks. Everything runs in this browser.</p>
      </header>

      <section className="upload" aria-label="Upload reviews">
        <label
          className={`dropzone${dragging ? ' is-dragging' : ''}`}
          data-testid="review-dropzone"
          onDragOver={(event) => {
            event.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault()
            setDragging(false)
            onFiles(event.dataTransfer?.files)
          }}
        >
          <IconUpload />
          <span className="dropzone-title">Drop a CSV or XLSX here</span>
          <span className="dropzone-sub">or choose a file. Up to 25 MB. Nothing is uploaded anywhere.</span>
          <input ref={inputRef} type="file" className="sr-only" data-testid="review-file-input" accept=".csv,.tsv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(event) => onFiles(event.target.files)} />
        </label>

        <div className="sample-box">
          <p className="control-label">No file handy?</p>
          <div className="sample-buttons">
            <button type="button" className="btn btn-reverse btn-small" data-testid="load-sample-button" disabled={busy !== ''} onClick={() => loadSample('csv')}>
              Load sample reviews
            </button>
            <button type="button" className="btn btn-hollow btn-small" data-testid="load-sample-xlsx-button" disabled={busy !== ''} onClick={() => loadSample('xlsx')}>
              Sample as XLSX
            </button>
          </div>
          <p className="sample-note" data-testid="sample-note">
            The sample reviews are synthetic. They were written for this demo and are not real customer reviews.
          </p>
        </div>
      </section>

      {busy !== '' && (
        <div className="progress" data-testid="review-progress" role="status">
          <span>{busy === 'reading' ? 'Reading file...' : `Mining reviews... ${Math.round(progress * 100)}%`}</span>
          <span className="progress-bar" aria-hidden="true">
            <span style={{ width: `${busy === 'reading' ? 15 : Math.max(5, progress * 100)}%` }} />
          </span>
        </div>
      )}

      {error && (
        <p className="notice notice-error" data-testid="review-error" role="alert">
          {error}
        </p>
      )}

      {fileNote && (
        <p className="notice notice-info" data-testid="review-file-note" role="status">
          {fileNote}
        </p>
      )}

      {file && (
        <section className="panel" aria-label="File and columns">
          <div className="panel-head">
            <div>
              <h2 className="panel-title">{file.name}</h2>
              <p className="panel-text" data-testid="review-summary">
                {plural(table.rows.length, 'row')}, {plural(table.headers.length, 'column')}
                {table.kind === 'xlsx' ? (sheetsUsed.length > 1 ? `, sheets ${listNames(sheetsUsed.map((name) => `"${name}"`))} read together` : `, sheet "${table.sheet}"`) : ''}
                {table.encoding ? `, read as ${table.encoding}` : ''}
                {extracted && mapping.text >= 0 ? `. ${plural(extracted.reviews.length, 'review')} used` : ''}
                {extracted && extracted.empty > 0 ? `, ${plural(extracted.empty, 'blank row')} skipped` : ''}
                {extracted && extracted.repeated > 0 ? `, ${plural(extracted.repeated, 'repeat')} skipped` : ''}
                {mined?.stats.avgRating != null ? `. Average rating ${mined.stats.avgRating}` : ''}.
              </p>
              {sheetsSkipped.length > 0 && (
                <p className="panel-text" data-testid="review-sheets-note">
                  This workbook has {plural(table.sheetCount, 'sheet')}. Not used: {listNames(sheetsSkipped.map((sheet) => `"${sheet.name}" (${SKIP_REASONS[sheet.reason] || sheet.reason})`))}.
                </p>
              )}
              {titleRows.length > 0 && (
                <p className="panel-text" data-testid="review-title-rows-note">
                  {plural(titleRows.length, 'title row')} above the table {titleRows.length === 1 ? 'was' : 'were'} set aside: {clip(titleRows.join(' / '), 120)}
                </p>
              )}
              {table.hadHeader === false && (
                <p className="panel-text" data-testid="review-no-header-note">
                  This file has no header row, so the columns are numbered and the first row is read as a review.
                  {table.headerDoubt === 'data' && ' That first row could also be a column title, so it is counted in the themes but never shown as a quote.'}
                </p>
              )}
              {table.hadHeader === true && table.headerDoubt === 'header' && (
                <p className="panel-text" data-testid="review-header-doubt-note">
                  The first row was read as column names, but it could be a review. If it is, add a header row above it and upload the file again.
                </p>
              )}
              {file.sample && (
                <p className="sample-flag" data-testid="sample-flag">
                  Synthetic sample data
                </p>
              )}
            </div>
            <button type="button" className="tool-button" data-testid="review-reset" onClick={reset}>
              Remove file
            </button>
          </div>

          <div className="column-grid">
            <label className="field">
              <span className="control-label">
                Review text column
                {detected && detected.text >= 0 && mapping.text === detected.text && <span className="auto-flag">auto detected</span>}
              </span>
              <select data-testid="text-column-select" value={mapping.text} onChange={setColumn('text')}>
                {mapping.text < 0 && <option value={-1}>Choose a column</option>}
                {columnOptions.map((option) => (
                  <option key={option.index} value={option.index}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="control-label">Rating column</span>
              <select data-testid="rating-column-select" value={mapping.rating} onChange={setColumn('rating')}>
                <option value={-1}>None</option>
                {columnOptions.map((option) => (
                  <option key={option.index} value={option.index}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="control-label">Product column</span>
              <select data-testid="product-column-select" value={mapping.product} onChange={setColumn('product')}>
                <option value={-1}>None</option>
                {columnOptions.map((option) => (
                  <option key={option.index} value={option.index}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {fileWarnings.map((warning, i) => (
            <p className="notice notice-info" data-testid="review-file-warning" key={i}>
              {warning}
            </p>
          ))}
          {extraNames.length > 0 && (
            <p className="notice notice-info" data-testid="review-extra-columns-note">
              {listNames([mapping.text, ...(mapping.extraText || [])].filter((i, at, all) => table.headers[i] !== undefined && all.indexOf(i) === at).sort((a, b) => a - b).map((i) => `"${table.headers[i]}"`))} are read together as one review.
              {mapping.consColumn >= 0 ? ` Everything in "${table.headers[mapping.consColumn]}" is treated as a complaint and kept out of the hooks.` : ''}
            </p>
          )}
          {extracted && extracted.truncated > 0 && (
            <p className="notice notice-info" data-testid="review-truncated-note">
              {plural(extracted.truncated, 'very long cell')} {extracted.truncated === 1 ? 'was' : 'were'} cut to the first {MAX_REVIEW_CHARS.toLocaleString('en-US')} characters. The rest of {extracted.truncated === 1 ? 'that cell' : 'those cells'} was not mined.
            </p>
          )}
          {extracted && extracted.damaged > 0 && (
            <p className="notice notice-info" data-testid="review-damaged-note">
              {plural(extracted.damaged, 'review')} {extracted.damaged === 1 ? 'holds' : 'hold'} characters that could not be read, or that may have been read wrong. Those sentences are counted in the themes but never shown as quotes.
            </p>
          )}

          {detected && detected.text >= 0 && detected.confidence === 'low' && mapping.text === detected.text && (
            <p className="notice notice-info" data-testid="column-low-confidence">
              Two columns look like review text. Check the preview and switch if this is the wrong one.
            </p>
          )}

          {previewCells.length > 0 && (
            <div className="preview" data-testid="column-preview">
              <p className="control-label">Preview of the review column</p>
              <ol>
                {previewCells.map((cell, i) => (
                  <li key={i}>{clip(cell, 220)}</li>
                ))}
              </ol>
            </div>
          )}
        </section>
      )}

      {mined && !mined.looksLikeReviews && (
        <p className="notice notice-error" data-testid="review-warning" role="alert">
          This column does not read like customer reviews: very few rows are written in the first person or carry any opinion. The results below may not be useful. Check the column choice above.
        </p>
      )}

      {mined && (
        <>
          <section className="insights" aria-label="What the reviews say">
            <div className="insight-main">
              <h2 className="section-title">
                Themes <span className="list-count">{mined.themes.length}</span>
              </h2>
              {mined.themes.length === 0 ? (
                <div className="empty">
                  <h3>No themes found</h3>
                  <p>The reviews are too short or too few to group. Try a file with more reviews.</p>
                </div>
              ) : (
                <ul className="theme-list" data-testid="themes-list">
                  {(allThemes ? mined.themes : mined.themes.slice(0, THEMES_SHOWN)).map((theme) => (
                    <li className="theme-card" key={theme.id} data-testid="theme-card" data-theme-id={theme.id}>
                      <div className="theme-head">
                        <h3 className="theme-name">{theme.label}</h3>
                        <span className="theme-count" data-testid="theme-count">
                          {plural(theme.reviewCount, 'review')}
                        </span>
                      </div>
                      <div className="theme-meter" role="img" aria-label={`${theme.positive} positive and ${theme.negative} negative mentions`}>
                        <span className="pos" style={{ flexGrow: theme.positive }} />
                        <span className="neg" style={{ flexGrow: theme.negative }} />
                        <span className="rest" style={{ flexGrow: Math.max(0, theme.mentions - theme.positive - theme.negative) }} />
                      </div>
                      <p className="theme-links">
                        {theme.angle && <span>Angle: {labelFor(taxonomyIndex, 'angles', theme.angle)}</span>}
                        {theme.painPoint && <span>Pain point: {labelFor(taxonomyIndex, 'painPoints', theme.painPoint)}</span>}
                        {theme.complaintLed && <span className="theme-flag">Mostly complaints. Only old way stories from it are quoted</span>}
                      </p>
                      <ul className="theme-quotes">
                        {theme.quotes.slice(0, 2).map((quote, i) => (
                          <li key={i} data-testid="theme-quote">
                            {clip(quote.text, 200)}
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              )}
              {mined.themes.length > THEMES_SHOWN && (
                <div className="list-footer">
                  <button type="button" className="btn btn-hollow btn-small" data-testid="themes-toggle" aria-expanded={allThemes} onClick={() => setAllThemes((v) => !v)}>
                    {allThemes ? 'Show fewer themes' : `Show all ${mined.themes.length} themes`}
                  </button>
                </div>
              )}
            </div>

            <div className="insight-side">
              <h2 className="section-title">Pain points</h2>
              {mined.painPoints.length === 0 ? (
                <p className="muted">No complaints or struggles stood out.</p>
              ) : (
                <ol className="pain-list" data-testid="pain-points-list">
                  {mined.painPoints.slice(0, 6).map((pain) => (
                    <li key={pain.themeId}>
                      <span className="pain-name">
                        {pain.label} <span className="pain-count">{pain.count}</span>
                      </span>
                      <span className="pain-quote">{clip(pain.quotes[0].text, 140)}</span>
                    </li>
                  ))}
                </ol>
              )}

              <h2 className="section-title">Emotional phrases</h2>
              {mined.phrases.length === 0 ? (
                <p className="muted">None found.</p>
              ) : (
                <ul className="phrase-list" data-testid="phrases-list">
                  {mined.phrases.map((phrase) => (
                    <li key={phrase.phrase} className={`phrase is-${phrase.polarity}`}>
                      {phrase.phrase} <span>{phrase.count}</span>
                    </li>
                  ))}
                </ul>
              )}

              <h2 className="section-title">Most quotable lines</h2>
              <ul className="theme-quotes" data-testid="top-quotes">
                {mined.quotes.slice(0, 5).map((quote, i) => (
                  <li key={i}>{clip(quote.text, 200)}</li>
                ))}
              </ul>
            </div>
          </section>

          <div className="review-hooks">
            <div className="sharpen-bar">
              <div>
                <button type="button" className="btn btn-primary btn-small" data-testid="sharpen-button" ref={sharpenButton} disabled={!apiKey || sharpening || hooks.length === 0} aria-busy={sharpening} onClick={sharpen}>
                  <IconSpark />
                  {sharpening ? 'Sharpening...' : 'Sharpen with Claude'}
                </button>
                {sharpening && <AiWait testId="sharpen-wait" elapsed={sharpenElapsed} limitMs={WAIT_LIMIT_MS} onCancel={() => sharpenAbort.current?.abort()} giveUpNote="and keeps your current hooks." returnFocus={sharpenButton} />}
                {!apiKey && (
                  <p className="control-hint">
                    Optional. Needs an Anthropic API key.{' '}
                    <button type="button" className="link-button" onClick={() => goTo('settings')}>
                      Add one in Settings
                    </button>
                  </p>
                )}
              </div>
              <label className="check">
                <input type="checkbox" data-testid="include-complaints" checked={includeComplaints} onChange={(event) => setIncludeComplaints(event.target.checked)} />
                <span>
                  Use low star complaints as pains
                  <small>Turn on for reviews of someone else's product.</small>
                </span>
              </label>
            </div>

            {sharpenNotice && (
              <p className={`notice notice-${sharpenNotice.kind}`} data-testid="sharpen-notice" role={sharpenNotice.kind === 'error' ? 'alert' : 'status'}>
                {sharpenNotice.text}
              </p>
            )}
            {offline.duplicatesRemoved > 0 && (
              <p className="notice notice-quiet" data-testid="review-dedupe-note">
                {plural(offline.duplicatesRemoved, 'duplicate')} removed, including lines already in the seed library.
              </p>
            )}
            {offline.skippedThemes > 0 && (
              <p className="notice notice-quiet" data-testid="review-skipped-note">
                {plural(offline.skippedThemes, 'theme')} {offline.skippedThemes === 1 ? 'is' : 'are'} mostly complaints about the product. No line is written for {offline.skippedThemes === 1 ? 'it' : 'them'}, and neither the complaints nor the praise in {offline.skippedThemes === 1 ? 'it' : 'them'} are quoted. A story about the old way of working can still be.
              </p>
            )}
            {offline.belowBar > 0 && (
              <p className="notice notice-quiet" data-testid="review-bar-note">
                {plural(offline.belowBar, 'other line')} graded under {REVIEW_HOOK_BAR} out of 10 and {offline.belowBar === 1 ? 'was' : 'were'} left out. Fewer, stronger hooks beat a long list.
              </p>
            )}
            {offline.neverClaimSkipped > 0 && (
              <p className="notice notice-quiet" data-testid="review-claims-note">
                {plural(offline.neverClaimSkipped, 'quote')} left out because {offline.neverClaimSkipped === 1 ? 'it makes' : 'they make'} a claim MagMod does not make, such as fitting every flash or never breaking.
              </p>
            )}

            <HookList
              hooks={hooks}
              testId="review-hooks-list"
              exportName="reviews"
              title="Review sourced hooks"
              empty={
                <div className="empty" data-testid="review-hooks-empty">
                  <h3>No hooks from this file</h3>
                  <p>No line in these reviews graded {REVIEW_HOOK_BAR} out of 10 or better as a hook. Longer, more specific reviews work best.</p>
                </div>
              }
            />
            <p className="muted small" data-testid="review-hooks-key">
              Cards marked Customer words quote one review word for word: everything inside the quotation marks is copied exactly, and the full sentence is shown underneath. Cards marked Written line were written for a theme. They only appear above a review that backs the line, and that review is shown as support, not as the source.
            </p>
          </div>
        </>
      )}

      {!file && busy === '' && !error && (
        <div className="empty" data-testid="reviews-empty">
          <h3>What you will get</h3>
          <p>Themes with counts and top quotes, the pains customers describe, the emotional phrases they repeat, and a short list of hooks that each show the review behind them.</p>
          <p className="muted small">Works with exports from Shopify review apps, Amazon, Google Sheets and survey tools. One column must hold the review text. Rating and product columns are picked up when present.</p>
        </div>
      )}
    </div>
  )
}
