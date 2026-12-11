/**
 * Copy text to the clipboard. Resolves true on success. Falls back to a hidden textarea when the
 * async clipboard is missing or refused. The fallback always removes its textarea and puts the
 * keyboard focus back where it was, whether the copy worked, failed or threw.
 */
export async function copyText(text) {
  const value = String(text ?? '')
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(value)
      return true
    }
  } catch {
    // fall through to the legacy path
  }
  const previous = document.activeElement
  let area = null
  try {
    area = document.createElement('textarea')
    area.value = value
    area.setAttribute('readonly', '')
    area.setAttribute('aria-hidden', 'true')
    area.tabIndex = -1
    area.style.position = 'fixed'
    area.style.top = '-1000px'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    return document.execCommand('copy') === true
  } catch {
    return false
  } finally {
    if (area) area.remove()
    // select() moved the focus into the textarea. Hand it back to the button that was pressed.
    if (previous && previous !== document.body && typeof previous.focus === 'function' && document.activeElement !== previous) {
      try {
        previous.focus({ preventScroll: true })
      } catch {
        // an element that can no longer take focus is fine to skip
      }
    }
  }
}
