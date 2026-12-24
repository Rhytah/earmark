import { hasFlag, setFlag } from './userFlags'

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
  const flag = `celebrated:${key}`
  // Old device-only marks still count, so nobody gets the same confetti twice.
  let seenHere = false
  try {
    seenHere = Boolean(localStorage.getItem(`earmark:celebrated:${key}`))
  } catch {
    // storage unavailable
  }
  if (seenHere || hasFlag(flag)) return false
  setFlag(flag)
  celebrate()
  return true
}
