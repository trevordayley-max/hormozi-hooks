import { useEffect, useState } from 'react'

/** Whole seconds since `active` became true. Back to 0 when it turns false. */
export function useElapsed(active) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    if (!active) {
      setSeconds(0)
      return undefined
    }
    const started = Date.now()
    setSeconds(0)
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 250)
    return () => window.clearInterval(timer)
  }, [active])
  return seconds
}

/**
 * Shown while a request to Claude is in flight: how long it has been, when the app gives up, and
 * a Cancel button. The seconds are a timer, not a live region, so a screen reader is not
 * interrupted every second.
 */
export default function AiWait({ elapsed, limitMs, onCancel, giveUpNote, cancelLabel = 'Cancel', testId = 'ai-wait' }) {
  const limit = Math.round(limitMs / 1000)
  return (
    <div className="ai-wait" data-testid={testId}>
      <p className="ai-wait-text">
        <span role="timer" aria-label="Time spent waiting for Claude" data-testid={`${testId}-elapsed`}>
          Waiting for Claude: <strong>{elapsed} s</strong>
        </span>
        <span className="ai-wait-limit">
          {' '}
          Gives up at {limit} s {giveUpNote}
        </span>
      </p>
      <button type="button" className="tool-button" data-testid={`${testId}-cancel`} onClick={onCancel}>
        {cancelLabel}
      </button>
    </div>
  )
}
