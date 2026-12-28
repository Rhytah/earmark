import test from 'node:test'
import assert from 'node:assert/strict'
import { spendingAllowance, spentSoFar, pickTopGoal } from './dashboardPace.js'

// Thu 24 Dec 2026: 8 days left including today; week Mon 21 – Sun 27.
const today = new Date(2026, 11, 24)

test('daily allowance spreads what was left this morning over the days to go', () => {
  const expenses = [{ date: '2026-12-24', amount: 20 }, { date: '2026-12-22', amount: 30 }, { date: '2026-12-02', amount: 500 }]
  const a = spendingAllowance({ month: '2026-12', income: 1000, remaining: 780, expenses, today })
  assert.equal(a.day.spent, 20)
  assert.equal(a.day.budget, 100) // (780 + 20) / 8
  assert.equal(a.week.spent, 50)
  assert.equal(a.week.days, 7)
  assert.equal(a.week.budget, Math.round(((780 + 50) / 11) * 7)) // left on Monday, over 11 days, × 7
})

test('the week is clipped to the month', () => {
  const a = spendingAllowance({ month: '2026-12', income: 1000, remaining: 100, today: new Date(2026, 11, 30) })
  assert.equal(a.week.days, 4) // Mon 28 – Thu 31
  const first = spendingAllowance({ month: '2026-12', income: 1000, remaining: 1000, today: new Date(2026, 11, 2) })
  assert.equal(first.week.days, 6) // Tue 1 – Sun 6
})

test('nothing left means a zero allowance; other months and no income give null', () => {
  assert.equal(spendingAllowance({ month: '2026-12', income: 1000, remaining: -50, today }).day.budget, 0)
  assert.equal(spendingAllowance({ month: '2026-11', income: 1000, remaining: 10, today }), null)
  assert.equal(spendingAllowance({ month: '2026-12', income: 0, remaining: 10, today }), null)
})

test('spent so far: today and this week, without needing income', () => {
  const expenses = [
    { date: '2026-12-24', amount: 20 },
    { date: '2026-12-21', amount: 30 },
    { date: '2026-12-20', amount: 500 }, // last week
    { date: '2026-12-26', amount: 70 }, // still to come
  ]
  assert.deepEqual(spentSoFar({ month: '2026-12', expenses, today }), { day: 20, week: 50 })
  assert.equal(spentSoFar({ month: '2026-11', expenses, today }), null)
})

test('top goal: closest to done, skipping archived and reached', () => {
  const goals = [
    { id: 'a', pct: 40 },
    { id: 'b', pct: 80 },
    { id: 'c', pct: 90, archived: true },
    { id: 'd', pct: 100 },
  ]
  const progressOf = (g) => ({ pct: g.pct, status: g.pct >= 100 ? 'done' : 'on_track' })
  assert.equal(pickTopGoal(goals, progressOf).goal.id, 'b')
  assert.equal(pickTopGoal([goals[3]], progressOf), null)
})
