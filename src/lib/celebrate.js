/** Fire a confetti burst (rendered by <ConfettiHost />). No-op for reduced-motion users. */
export function celebrate() {
  if (typeof window === 'undefined') return
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
  window.dispatchEvent(new CustomEvent('earmark:celebrate'))
}

/**
 * Celebrate something at most once per browser, keyed by `key` (e.g. user + month).
 * Returns true if it fired.
 */
export function celebrateOnce(key) {
  try {
    const storageKey = `earmark:celebrated:${key}`
    if (localStorage.getItem(storageKey)) return false
    localStorage.setItem(storageKey, '1')
  } catch {
    // storage unavailable — still celebrate, just not deduplicated
  }
  celebrate()
  return true
}
