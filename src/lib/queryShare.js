/**
 * Share identical reads between hooks that mount at the same moment.
 *
 * The Dashboard used to fetch this month's expenses twice (the page and the
 * "log today" reminder) and several months of income/investments more than once.
 * Now, calls with the same key within a short window get the same request.
 *
 * Any change clears the table's shared results first, so a refetch after a save
 * always goes to the server: the app-wide change events are listened to here at
 * module load — before any hook's own listener — and hooks also call
 * `forgetShared(table)` after their own writes.
 */
const TTL_MS = 2000
const cache = new Map() // key -> { at, promise }

export function sharedQuery(table, key, run) {
  const full = `${table}|${key}`
  const hit = cache.get(full)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.promise
  const promise = Promise.resolve().then(run)
  cache.set(full, { at: Date.now(), promise })
  // Never keep a failed read around.
  promise.then(
    (res) => res?.error && cache.delete(full),
    () => cache.delete(full),
  )
  return promise
}

export function forgetShared(table) {
  if (!table) return cache.clear()
  for (const k of cache.keys()) if (k.startsWith(`${table}|`)) cache.delete(k)
}

if (typeof window !== 'undefined') {
  const on = (event, table) => window.addEventListener(event, () => forgetShared(table))
  on('earmark:expenses-synced', 'expenses')
  on('earmark:income-changed', 'income_entries')
  on('earmark:investments-changed', 'investment_transactions')
  on('earmark:offline-queue', null)
}
