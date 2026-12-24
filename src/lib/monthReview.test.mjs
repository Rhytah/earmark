import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildMonthReview, monthBounds, pctChange, previousMonth } from './monthReview.js'

const e = (category, amount, date = '2026-11-10', description = '') => ({ category, amount, date, description, id: `${category}${amount}` })

test('compares spending and income with the previous month', () => {
  const r = buildMonthReview({
    expenses: [e('Groceries', 300_000), e('Transport', 150_000, '2026-11-12'), e('Dining', 80_000)],
    prevExpenses: [e('Groceries', 200_000, '2026-10-10'), e('Transport', 200_000, '2026-10-11')],
    income: [{ amount: 3_000_000 }],
    prevIncome: [{ amount: 3_000_000 }],
    budget: [
      { category: 'Groceries', amount: 250_000, type: 'variable' },
      { category: 'Transport', amount: 250_000, type: 'fixed' },
      { category: 'Emergency fund', amount: 100, type: 'savings' },
    ],
  })
  assert.equal(r.spent, 530_000)
  assert.equal(r.spentChange, 33)
  assert.equal(r.saved, 2_470_000)
  assert.equal(r.savedRate, 82)
  assert.deepEqual(r.changes.map((c) => [c.category, c.diff]), [
    ['Groceries', 100_000],
    ['Dining', 80_000],
    ['Transport', -50_000],
  ])
  assert.deepEqual(r.newCategories, ['Dining'])
  assert.equal(r.biggest[0].amount, 300_000)
  assert.deepEqual(r.overBudget, [{ category: 'Groceries', spent: 300_000, budget: 250_000 }])
  assert.equal(r.daysLogged, 2)
})

test('an empty month and a first month', () => {
  assert.equal(buildMonthReview({ expenses: [], prevExpenses: [], income: [], prevIncome: [] }).empty, true)
  const first = buildMonthReview({ expenses: [e('Food', 10)], prevExpenses: [], income: [], prevIncome: [] })
  assert.equal(first.spentChange, null)
  assert.deepEqual(first.newCategories, []) // nothing to compare against
  assert.equal(pctChange(0, 0), 0)
})

test('month helpers', () => {
  assert.equal(previousMonth('2026-01'), '2025-12')
  assert.deepEqual(monthBounds('2028-02'), { start: '2028-02-01', end: '2028-02-29' })
})
