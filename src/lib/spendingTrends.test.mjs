import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addMonths, buildSpendingTrends } from './spendingTrends.js'

const e = (date, amount, category = 'Groceries') => ({ date, amount, category })
const today = new Date(2026, 11, 10)

test('projects the month from what is usually spent after today', () => {
  const t = buildSpendingTrends(
    [
      e('2026-10-02', 100_000), e('2026-10-20', 300_000),
      e('2026-11-02', 100_000), e('2026-11-28', 500_000),
      e('2026-12-03', 150_000),
    ],
    { today, income: 1_000_000 },
  )
  assert.deepEqual(t.thisMonth, { spent: 150_000, total: 550_000, low: 450_000, high: 650_000, basis: 'history' })
  assert.equal(t.nextMonth, Math.round((400_000 + 600_000 + 550_000) / 3))
  assert.equal(t.outlook.total, (1_000_000 - t.nextMonth) * 6)
  assert.deepEqual(t.chart.map((c) => [c.month, c.kind]), [
    ['2026-10', 'past'], ['2026-11', 'past'], ['2026-12', 'current'], ['2027-01', 'next'],
  ])
})

test('an expense logged ahead of time is not counted twice', () => {
  const t = buildSpendingTrends([e('2026-11-02', 100_000), e('2026-11-28', 500_000), e('2026-12-28', 500_000)], { today })
  assert.equal(t.thisMonth.spent, 0)
  assert.equal(t.thisMonth.total, 500_000)
})

test('trends ignore the month in progress', () => {
  const months = ['06', '07', '08', '09', '10', '11']
  const rows = months.map((m, i) => e(`2026-${m}-05`, i < 3 ? 200_000 : 300_000))
  const t = buildSpendingTrends([...rows, e('2026-12-01', 1_000)], { today })
  assert.equal(t.overall.changePct, 50)
  assert.equal(t.overall.span, 3)
  assert.equal(t.movers[0].category, 'Groceries')
  assert.equal(t.movers[0].direction, 'up')
})

test('small moves are steady, and a category new to the recent months has no percentage', () => {
  const t = buildSpendingTrends(
    [e('2026-10-02', 100_000), e('2026-11-02', 105_000), e('2026-11-03', 80_000, 'Gym')],
    { today },
  )
  assert.deepEqual(t.movers.map((m) => [m.category, m.changePct]), [['Gym', null]])
})

test('a partly tracked first month and untracked months are left out', () => {
  const t = buildSpendingTrends(
    [e('2026-08-25', 10_000), e('2026-09-01', 400_000), e('2026-11-01', 400_000)],
    { today },
  )
  assert.equal(t.finishedCount, 2)
  assert.equal(t.usual, 400_000)
  assert.deepEqual(t.chart.map((c) => c.spent), [400_000, 0, 400_000, 0, 0])
})

test('flags budgets heading over, using the amount planned for this month', () => {
  const rows = [
    e('2026-11-02', 100_000), e('2026-11-20', 200_000), e('2026-12-02', 150_000),
    e('2026-11-25', 900_000, 'Emergency fund'),
    e('2026-11-26', 600_000, 'School fees'),
  ]
  const t = buildSpendingTrends(rows, {
    today,
    budget: [
      { category: 'Groceries', amount: 300_000, type: 'variable' },
      { category: 'Emergency fund', amount: 100_000, type: 'savings' },
      { category: 'School fees', amount: 200_000, period: 'quarter', period_amount: 600_000, timing: 'due', due_months: [3] },
    ],
  })
  assert.deepEqual(t.atRisk.map((r) => [r.category, r.overBy, r.alreadyOver]), [['Groceries', 50_000, false]])
})

test('first month: paces everyday spending and waits for a week of data', () => {
  const rows = [e('2026-12-01', 750_000, 'Rent'), e('2026-12-05', 100_000)]
  const t = buildSpendingTrends(rows, { today })
  assert.equal(t.thisMonth.basis, 'pace')
  assert.equal(t.thisMonth.total, 850_000 + 210_000)
  assert.equal(t.nextMonth, null)
  // One subscription payment is not a pace: 100,000 by day 10 isn't heading for 310,000.
  const budgeted = buildSpendingTrends(rows, { today, budget: [{ category: 'Groceries', amount: 150_000, type: 'variable' }] })
  assert.deepEqual(budgeted.atRisk, [])
  assert.equal(t.overall, null)
  assert.equal(buildSpendingTrends(rows, { today: new Date(2026, 11, 5) }).thisMonth, null)
})

test('nothing logged, and month arithmetic across years', () => {
  assert.equal(buildSpendingTrends([], { today }).hasData, false)
  assert.equal(addMonths('2026-12', 1), '2027-01')
  assert.equal(addMonths('2026-01', -1), '2025-12')
})
