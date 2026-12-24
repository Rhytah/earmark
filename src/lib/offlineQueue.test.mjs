import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

// Minimal browser globals for the queue.
const store = new Map()
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
}
globalThis.window = { dispatchEvent: () => {} }
globalThis.CustomEvent = class { constructor(type) { this.type = type } }

const q = await import('./offlineQueue.js')

beforeEach(() => store.clear())

test('queued rows show up for their space and dates', () => {
  q.enqueueOffline('expenses', { date: '2026-12-01', amount: 100, shared_profile_id: null })
  q.enqueueOffline('expenses', { date: '2026-12-02', amount: 200, shared_profile_id: 'home' })
  q.enqueueOffline('income_entries', { date: '2026-12-03', amount: 300 })
  assert.equal(q.pendingRows('expenses').length, 1)
  assert.equal(q.pendingRows('expenses', { spaceId: 'home' })[0].amount, 200)
  assert.equal(q.pendingRows('expenses', { start: '2026-12-02' }).length, 0)
  assert.equal(q.pendingCount(), 3)
})

test('flush sends in order, stops while offline, drops rejected rows', async () => {
  q.enqueueOffline('expenses', { date: '2026-12-01', amount: 1 })
  q.enqueueOffline('expenses', { date: '2026-12-01', amount: -5 })
  q.enqueueOffline('expenses', { date: '2026-12-01', amount: 3 })
  const calls = []
  let offline = true
  const insert = async (table, row) => {
    calls.push(row.amount)
    if (offline) return { error: { message: 'TypeError: Failed to fetch' } }
    return row.amount < 0 ? { error: { message: 'violates check constraint' } } : { error: null }
  }
  let r = await q.flushQueue(insert)
  assert.deepEqual(r, { sent: 0, rejected: [], remaining: 3 })
  offline = false
  r = await q.flushQueue(insert)
  assert.equal(r.sent, 2)
  assert.equal(r.rejected.length, 1)
  assert.equal(r.remaining, 0)
})

test('pending rows can be edited and removed', () => {
  const row = q.enqueueOffline('expenses', { date: '2026-12-01', amount: 1 })
  assert.ok(q.isOfflineId(row.id))
  q.updatePending(row.id, { amount: 9 })
  assert.equal(q.pendingRows('expenses')[0].amount, 9)
  q.removePending(row.id)
  assert.equal(q.pendingCount(), 0)
})

test('network errors are told apart from server errors', () => {
  assert.ok(q.isNetworkError({ message: 'TypeError: Load failed' }))
  assert.ok(!q.isNetworkError({ message: 'new row violates row-level security policy' }))
})
