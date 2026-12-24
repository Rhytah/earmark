import test from 'node:test'
import assert from 'node:assert/strict'
import {
  amountForMonth,
  amountForRange,
  budgetForMonth,
  describeLine,
  fromMonthly,
  monthlyAverage,
  normalizeLine,
  periodRange,
  quarterlyMonths,
  withMonthly,
} from './budgetPeriods.js'

const fmt = (n) => new Intl.NumberFormat('en-US').format(n)

test('a line saved before periods existed is a monthly line', () => {
  const l = normalizeLine({ category: 'Groceries', amount: 400000, type: 'variable' })
  assert.equal(l.period, 'month')
  assert.equal(l.period_amount, 400000)
  assert.equal(l.timing, 'spread')
  assert.equal(monthlyAverage(l), 400000)
  assert.equal(amountForMonth(l, '2026-12'), 400000)
})

test('weekly, quarterly and yearly lines average out per month', () => {
  assert.equal(monthlyAverage({ period: 'week', period_amount: 120000 }), 520000)
  assert.equal(monthlyAverage({ period: 'quarter', period_amount: 900000 }), 300000)
  assert.equal(monthlyAverage({ period: 'year', period_amount: 600000 }), 50000)
  assert.equal(withMonthly({ category: 'Food', period: 'week', period_amount: 120000 }).amount, 520000)
})

test('a due bill only counts in its due months', () => {
  const fees = { period: 'quarter', period_amount: 1800000, timing: 'due', due_months: [1] }
  assert.deepEqual(normalizeLine(fees).due_months, [1, 4, 7, 10])
  assert.equal(amountForMonth(fees, '2027-01'), 1800000)
  assert.equal(amountForMonth(fees, '2027-02'), 0)
  const insurance = { period: 'year', period_amount: 600000, timing: 'due', due_months: [3, 9] }
  assert.deepEqual(normalizeLine(insurance).due_months, [3], 'a yearly bill has one due month')
  assert.equal(amountForMonth(insurance, '2027-03'), 600000)
  // Still averages to the same per month for code that only knows `amount`.
  assert.equal(withMonthly(insurance).amount, 50000)
})

test('due without months, or on a monthly line, falls back to spread', () => {
  assert.equal(normalizeLine({ period: 'year', period_amount: 1200, timing: 'due', due_months: [] }).timing, 'spread')
  assert.equal(normalizeLine({ period: 'month', amount: 5, timing: 'due', due_months: [2] }).timing, 'spread')
})

test('quarterlyMonths always includes the chosen month', () => {
  assert.deepEqual(quarterlyMonths(5), [2, 5, 8, 11])
  assert.deepEqual(quarterlyMonths(12), [3, 6, 9, 12])
})

test('budgetForMonth swaps each amount for that month', () => {
  const budget = [
    { category: 'Rent', amount: 800000 },
    { category: 'Fees', period: 'quarter', period_amount: 900000, timing: 'due', due_months: [1], amount: 300000 },
  ]
  assert.deepEqual(budgetForMonth(budget, '2027-02').map((b) => b.amount), [800000, 0])
  assert.deepEqual(budgetForMonth(budget, '2027-04').map((b) => b.amount), [800000, 900000])
})

test('periodRange covers weeks (Mon–Sun), months, quarters and years', () => {
  const w = periodRange('week', '2026-12-24') // a Thursday
  assert.equal(w.start, '2026-12-21')
  assert.equal(w.end, '2026-12-27')
  assert.equal(w.prev, '2026-12-14')
  const across = periodRange('week', '2026-12-31')
  assert.deepEqual(across.daysByMonth, { '2026-12': 4, '2027-01': 3 })
  assert.equal(across.label, '28 Dec – 3 Jan')

  const m = periodRange('month', '2026-02-10')
  assert.equal(m.start, '2026-02-01')
  assert.equal(m.end, '2026-02-28')
  assert.equal(m.label, 'February 2026')
  assert.equal(m.next, '2026-03-01')

  const q = periodRange('quarter', '2026-11-05')
  assert.deepEqual(q.months, ['2026-10', '2026-11', '2026-12'])
  assert.equal(q.label, 'Oct–Dec 2026')
  assert.equal(q.next, '2027-01-01')

  const y = periodRange('year', '2026-06-01')
  assert.equal(y.months.length, 12)
  assert.equal(y.end, '2026-12-31')
})

test('amountForRange scales each line to the view', () => {
  const weekly = { period: 'week', period_amount: 100000 }
  const monthly = { amount: 310000 }
  const yearlyDue = { period: 'year', period_amount: 600000, timing: 'due', due_months: [3] }

  assert.equal(amountForRange(weekly, periodRange('week', '2026-12-24')), 100000)
  assert.equal(amountForRange(weekly, periodRange('year', '2026-12-24')), 5200000)
  // A week in December takes 7/31 of the month.
  assert.equal(amountForRange(monthly, periodRange('week', '2026-12-24')), 70000)
  assert.equal(amountForRange(monthly, periodRange('quarter', '2026-12-24')), 930000)
  assert.equal(amountForRange(yearlyDue, periodRange('quarter', '2027-02-01')), 600000)
  assert.equal(amountForRange(yearlyDue, periodRange('quarter', '2027-05-01')), 0)
  assert.equal(amountForRange(yearlyDue, periodRange('year', '2027-05-01')), 600000)
})

test('describeLine and fromMonthly read naturally', () => {
  assert.equal(describeLine({ amount: 400000 }, fmt), 'UGX 400,000 a month')
  assert.equal(describeLine({ period: 'week', period_amount: 100000 }, fmt), 'UGX 100,000 a week · about UGX 433,333 a month')
  assert.equal(
    describeLine({ period: 'quarter', period_amount: 900000, timing: 'due', due_months: [1] }, fmt),
    'UGX 900,000 a quarter · due Jan, Apr, Jul, Oct',
  )
  assert.equal(fromMonthly(433333, 'week'), 100000)
  assert.equal(fromMonthly(50000, 'year'), 600000)
})
