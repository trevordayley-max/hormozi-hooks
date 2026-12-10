// Roving tabindex helper: a group of buttons that is one Tab stop, with the arrow keys moving
// between the buttons inside it. Pure function so it can be tested without a browser.

/**
 * The index to move to for a key press, or null when the key is not a movement key.
 * Arrow keys wrap around. Home and End jump to the ends.
 */
export function rovingIndex(key, index, count) {
  if (!Number.isInteger(count) || count <= 0) return null
  const at = Math.min(Math.max(0, Number.isInteger(index) ? index : 0), count - 1)
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return (at + 1) % count
    case 'ArrowLeft':
    case 'ArrowUp':
      return (at - 1 + count) % count
    case 'Home':
      return 0
    case 'End':
      return count - 1
    default:
      return null
  }
}

/**
 * Where the keyboard focus should go after an item is removed from a list: the item that took its
 * place, or the new last item, or -1 when the list is now empty (focus the list heading instead).
 */
export function focusIndexAfterRemoval(removedIndex, remaining) {
  if (!Number.isInteger(remaining) || remaining <= 0) return -1
  if (!Number.isInteger(removedIndex) || removedIndex < 0) return 0
  return Math.min(removedIndex, remaining - 1)
}
