import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { shouldReturnFocus } from '../lib/roving.js'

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
 *
 * `returnFocus` is a ref to the button that started the request. This row disappears when the
 * request ends, and if the keyboard focus was on Cancel at that moment (or Cancel was pressed) it
 * would fall to the page body. It is handed back to that button.
 */
export default function AiWait({ elapsed, limitMs, onCancel, giveUpNote, cancelLabel = 'Cancel', testId = 'ai-wait', returnFocus }) {
  const limit = Math.round(limitMs / 1000)
  const cancelButton = useRef(null)
  const pressed = useRef(false)
  const target = useRef(returnFocus)
  target.current = returnFocus

  useLayoutEffect(
    () => () => {
      // Runs while the Cancel button is still in the page, so this is the last moment to ask.
      const wasOnControl = pressed.current || (cancelButton.current !== null && document.activeElement === cancelButton.current)
      if (!wasOnControl) return
      window.setTimeout(() => {
        const next = target.current?.current
        if (shouldReturnFocus({ wasOnControl, active: document.activeElement, body: document.body, target: next })) next.focus({ preventScroll: true })
      }, 0)
    },
    [],
  )

  const cancel = () => {
    pressed.current = true
    onCancel?.()
  }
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
      <button type="button" className="tool-button" data-testid={`${testId}-cancel`} ref={cancelButton} onClick={cancel}>
        {cancelLabel}
      </button>
    </div>
  )
}
