/**
 * Small "already done" marks — a dismissed win, a leftover handled, an expense
 * marked "it's spending" — kept on this device and on the account, so another
 * phone doesn't ask again.
 *
 * The account copy lives in the signed-in user's metadata (`earmark_flags`),
 * capped to the newest entries so it stays tiny. Reads are instant: the
 * AuthProvider hands the user over with `syncFlagsFromUser`.
 */

const LOCAL_PREFIX = 'earmark:flag:'
const MAX_REMOTE = 300
const PUSH_DELAY_MS = 1500

let remote = {}
let pushTimer = null

/** Called by the AuthProvider whenever the signed-in user changes. */
export function syncFlagsFromUser(user) {
  remote = { ...(user?.user_metadata?.earmark_flags || {}) }
}

export function hasFlag(key) {
  if (remote[key]) return true
  try {
    return Boolean(localStorage.getItem(LOCAL_PREFIX + key))
  } catch {
    return false
  }
}

/** Keep only the newest marks (values are timestamps). */
export function pruneFlags(flags, max = MAX_REMOTE) {
  const entries = Object.entries(flags)
  if (entries.length <= max) return flags
  return Object.fromEntries(entries.sort((a, b) => b[1] - a[1]).slice(0, max))
}

export function setFlag(key) {
  try {
    localStorage.setItem(LOCAL_PREFIX + key, '1')
  } catch {
    // storage unavailable — the account copy still holds it
  }
  remote[key] = Date.now()
  push()
}

/** Undo a mark, so its card shows again. */
export function clearFlag(key) {
  try {
    localStorage.removeItem(LOCAL_PREFIX + key)
  } catch {
    // storage unavailable
  }
  delete remote[key]
  push()
}

function push() {
  clearTimeout(pushTimer)
  // Several marks in a row (e.g. dismissing a few rows) go up together.
  pushTimer = setTimeout(() => {
    remote = pruneFlags(remote)
    // Loaded on use, so these helpers stay importable without a Supabase client (tests).
    void import('./supabase')
      .then(({ supabase }) => supabase.auth.updateUser({ data: { earmark_flags: remote } }))
      .then(({ error }) => error && console.warn('[flags] could not save to the account', error.message))
  }, PUSH_DELAY_MS)
}
