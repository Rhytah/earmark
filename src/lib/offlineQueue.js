/**
 * Entries added while offline wait here (localStorage) and are sent when the
 * connection is back. Only new expenses and income are queued; edits and deletes
 * of saved entries need a connection.
 */

const KEY = 'earmark:offline-queue'
export const OFFLINE_ID_PREFIX = 'offline-'

function read() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]')
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

function write(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
  } catch {
    // Storage full or unavailable: the entry can't be kept offline.
  }
  window.dispatchEvent(new CustomEvent('earmark:offline-queue'))
}

/** A failed request that means "no connection", not "the server said no". */
export function isNetworkError(error) {
  if (!error) return false
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed|the internet connection appears to be offline/i.test(
    String(error.message || error),
  )
}

export function isOfflineId(id) {
  return String(id || '').startsWith(OFFLINE_ID_PREFIX)
}

/** Queue a row; returns how it should look in lists until it syncs. */
export function enqueueOffline(table, row) {
  const id = `${OFFLINE_ID_PREFIX}${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const item = { id, table, row, queued_at: new Date().toISOString() }
  write([...read(), item])
  return { ...row, id, created_at: item.queued_at, _pending: true }
}

/** Queued rows for a table, shaped like saved rows (with _pending). */
export function pendingRows(table, { spaceId = null, start = null, end = null } = {}) {
  return read()
    .filter((q) => q.table === table)
    .map((q) => ({ ...q.row, id: q.id, created_at: q.queued_at, _pending: true }))
    .filter((r) => (r.shared_profile_id ?? null) === spaceId)
    .filter((r) => (!start || r.date >= start) && (!end || r.date <= end))
}

export function updatePending(id, patch) {
  write(read().map((q) => (q.id === id ? { ...q, row: { ...q.row, ...patch } } : q)))
}

export function removePending(id) {
  write(read().filter((q) => q.id !== id))
}

export function pendingCount() {
  return read().length
}

/**
 * Send queued rows in order. insert(table, row) → { error }.
 * Stops at the first network failure (still offline); drops rows the server rejects.
 * Returns { sent, rejected: [{ row, message }], remaining }.
 */
export async function flushQueue(insert) {
  let sent = 0
  const rejected = []
  for (const item of read()) {
    const { error } = await insert(item.table, item.row)
    if (error && isNetworkError(error)) break
    removePending(item.id)
    if (error) rejected.push({ row: item.row, table: item.table, message: error.message })
    else sent += 1
  }
  return { sent, rejected, remaining: read().length }
}
