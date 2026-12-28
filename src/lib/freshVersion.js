/**
 * After an update, a tab that was already open asks for page files that no longer exist.
 * Reload it once to pick up the new version, instead of leaving a blank page.
 */
const KEY = 'earmark:reloaded-for-update'
const AGAIN_AFTER_MS = 60_000

/** Not while offline, and not twice in a row: then something else is wrong. */
export function shouldReload(now, last, online) {
  return online && now - (Number(last) || 0) > AGAIN_AFTER_MS
}

export function reloadWhenOutdated() {
  window.addEventListener('vite:preloadError', () => {
    try {
      if (!shouldReload(Date.now(), sessionStorage.getItem(KEY), navigator.onLine !== false)) return
      sessionStorage.setItem(KEY, String(Date.now()))
    } catch {
      return // Can't remember the reload, so it could loop.
    }
    window.location.reload()
  })
}
