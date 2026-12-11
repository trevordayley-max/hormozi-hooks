import { useEffect, useRef, useState } from 'react'
import { useApp } from '../context.js'
import { DIMENSIONS, hookValues, labelFor } from '../lib/taxonomy.js'
import { describeRelaxed } from '../lib/generator.js'
import { reviewHookKind } from '../lib/reviews.js'
import { IconCheck, IconCopy, IconStar } from './icons.jsx'

const PROOF_TIP = 'Needs proof: this line makes a claim, quotes a customer or uses a number. Check it against a real source before it runs.'

// Only plain text is ever put on a card, whatever a hook object holds.
const plain = (value) => (typeof value === 'string' ? value : '')

/** One hook: the line itself, where it came from, how it is tagged, and the two actions. */
export default function HookCard({ hook, number, onBeforeToggle }) {
  const { taxonomyIndex, isFavorite, toggleFavorite, copyHook } = useApp()
  const [copied, setCopied] = useState(false)
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])

  const favorite = isFavorite(hook)
  const source = ['ai', 'review'].includes(hook.source) ? hook.source : 'library'
  const text = plain(hook.text)
  const quote = plain(hook.quote)
  const theme = plain(hook.theme)
  // A review hook is either the customer's own words or a line written from the reviews. Say which.
  const written = source === 'review' && reviewHookKind({ source, text, quote }) === 'themeLine'
  const product = plain(hook.product)
  const relaxed = Array.isArray(hook.nearMatch?.relaxed) ? hook.nearMatch.relaxed : []

  const onCopy = async () => {
    const ok = await copyHook(hook)
    if (!ok) return
    setCopied(true)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied(false), 1600)
  }

  const tags = DIMENSIONS.map((dim) => ({
    key: dim.key,
    label: dim.label,
    value: hookValues(hook, dim)
      .map((id) => labelFor(taxonomyIndex, dim.key, id))
      .join(', '),
  })).filter((t) => t.value)
  if (product) tags.push({ key: 'product', label: 'Product', value: product })

  return (
    <li className={`hook-card source-${source}`} data-testid="hook-card" data-source={source} data-near-match={hook.nearMatch ? 'true' : 'false'} data-hook-id={hook.id}>
      <div className="hook-number" aria-hidden="true">
        {String(number).padStart(2, '0')}
      </div>
      <div className="hook-main">
        {(source !== 'library' || hook.nearMatch || hook.needsProof) && (
          <div className="badges">
            {source === 'ai' && (
              <span className="badge badge-ai" data-testid="badge-ai">
                AI
              </span>
            )}
            {source === 'review' && (
              <span className="badge badge-review" data-testid="badge-review" data-kind={written ? 'written-line' : 'customer-words'}>
                {written ? 'Written line' : 'Customer words'}
              </span>
            )}
            {source === 'review' && hook.ai && (
              <span className="badge badge-ai" data-testid="badge-ai">
                AI sharpened
              </span>
            )}
            {hook.nearMatch && (
              <span className="badge badge-near" data-testid="badge-near-match" title={`Does not match your ${describeRelaxed(relaxed)} filter`}>
                Near match<span className="badge-detail">: {describeRelaxed(relaxed)} differs</span>
              </span>
            )}
            {hook.needsProof && (
              // The badge stays small to look at. The focusable box around it is 44 px tall so it is easy to tap.
              <span className="proof-target has-tip" data-testid="badge-needs-proof" tabIndex={0} role="note" aria-label={PROOF_TIP} data-tip={PROOF_TIP} title={PROOF_TIP}>
                <span className="badge badge-proof">Needs proof</span>
              </span>
            )}
          </div>
        )}

        <p className="hook-text" data-testid="hook-text">
          {text}
        </p>

        {source === 'review' && quote && (
          <figure className="hook-quote">
            <figcaption>
              <span data-testid="quote-caption">{written ? 'Review behind this line' : 'Original quote'}</span>
              {theme ? (
                <>
                  {' · theme: '}
                  <span data-testid="hook-theme">{theme}</span>
                </>
              ) : null}
            </figcaption>
            <blockquote data-testid="original-quote">{quote}</blockquote>
          </figure>
        )}

        {tags.length > 0 && (
          <dl className="hook-tags">
            {tags.map((tag) => (
              <div className="hook-tag" key={tag.key} data-testid={`hook-tag-${tag.key}`}>
                <dt>{tag.label}</dt>
                <dd>{tag.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      <div className="hook-actions">
        {typeof hook.score === 'number' && (
          <span className="hook-score" data-testid="hook-score" title="Editor score out of 10">
            <span className="sr-only">Score </span>
            {hook.score}
            <span className="hook-score-max">/10</span>
          </span>
        )}
        <button
          type="button"
          className={`icon-button favorite-button${favorite ? ' is-on' : ''}`}
          data-testid="favorite-button"
          aria-pressed={favorite}
          aria-label={favorite ? 'Remove from favorites' : 'Add to favorites'}
          title={favorite ? 'Remove from favorites' : 'Add to favorites'}
          onClick={() => {
            onBeforeToggle?.(hook, favorite)
            toggleFavorite(hook)
          }}
        >
          <IconStar filled={favorite} />
        </button>
        <button type="button" className={`icon-button copy-button${copied ? ' is-done' : ''}`} data-testid="copy-button" aria-label={copied ? 'Copied' : 'Copy hook'} title="Copy hook" onClick={onCopy}>
          {copied ? <IconCheck /> : <IconCopy />}
        </button>
      </div>
    </li>
  )
}
