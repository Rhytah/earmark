import { test } from 'node:test'
import assert from 'node:assert/strict'
import { goalProgress } from './savingsProgress.js'

const today = '2026-12-24'

test('progress and the monthly amount needed for a deadline', () => {
  const p = goalProgress({ target: 2_000_000, target_date: '2027-06-24' }, [
    { amount: 300_000, date: '2026-10-05' },
    { amount: 300_000, date: '2026-11-05' },
    { amount: 400_000, date: '2026-12-05' },
  ], today)
  assert.equal(p.saved, 1_000_000)
  assert.equal(p.pct, 50)
  assert.equal(p.monthlyNeeded, 166_667) // 1M over 6 months
  assert.equal(p.pace, 333_333)
  assert.equal(p.status, 'on_track')
  assert.equal(p.eta, '2027-03')
})

test('withdrawals count against the goal; behind schedule', () => {
  const p = goalProgress({ target: 1_000_000, target_date: '2027-02-24' }, [
    { amount: 200_000, date: '2026-12-01' },
    { amount: -50_000, date: '2026-12-10' },
  ], today)
  assert.equal(p.saved, 150_000)
  assert.equal(p.status, 'behind')
})

test('reached, overdue and no deadline', () => {
  assert.equal(goalProgress({ target: 100 }, [{ amount: 150, date: today }], today).status, 'done')
  assert.equal(goalProgress({ target: 100 }, [{ amount: 150, date: today }], today).pct, 100)
  assert.equal(goalProgress({ target: 100, target_date: '2026-12-01' }, [], today).status, 'overdue')
  const none = goalProgress({ target: 100 }, [], today)
  assert.equal(none.status, 'no_date')
  assert.equal(none.eta, null)
})
