import test from 'node:test'
import assert from 'node:assert/strict'
import { amountToCover, billsByLine, budgetForBills, lineForBills, withoutLine } from './budgetBills.js'
import { monthlyAverage, periodRange } from './budgetPeriods.js'
import { paidOn } from './recurringSchedule.js'

const bill = (over = {}) => ({
  id: 'rent', kind: 'expense', active: true, name: 'Rent', category: 'Housing', amount: 750000,
  frequency: 'monthly', anchor_date: '2026-12-01', period_index: 0, next_due: '2026-12-01', ...over,
})
const budget = [{ category: 'Housing', amount: 800000, type: 'fixed' }]
const run = ({ bills = [bill()], expenses = [], view = 'month', at = '2026-12-10', today = '2026-12-10', lines = budget } = {}) =>
  billsByLine({ bills, budget: lines, expenses, range: periodRange(view, at), today })

test('an unpaid bill is still to pay, and overdue once its day has passed', () => {
  const { byLine, toPay } = run()
  assert.equal(toPay, 750000)
  assert.deepEqual(byLine.Housing.bills[0].unpaid, [{ due: '2026-12-01', amount: 750000, overdue: true }])
  assert.equal(byLine.Housing.bills[0].next, '2027-01-01')
  assert.equal(byLine.Housing.short, 0)
})

test('a paid bill shows as paid and nothing is left to pay', () => {
  const paid = bill({ period_index: 1, next_due: '2027-01-01' })
  const e = { id: 'e1', recurring_id: 'rent', date: '2026-12-01', amount: 760000, category: 'Housing', description: 'Rent' }
  const { byLine, toPay } = run({ bills: [paid], expenses: [e] })
  assert.equal(toPay, 0)
  assert.deepEqual(byLine.Housing.bills[0].paid, [{ date: '2026-12-01', amount: 760000 }])
  assert.equal(byLine.Housing.bills[0].next, '2027-01-01')
})

test('rent typed in as an expense isn’t asked for twice', () => {
  const typed = { id: 'e1', date: '2026-12-02', amount: 750000, category: 'Housing', description: 'Rent for December' }
  assert.equal(run({ expenses: [typed] }).toPay, 0)
  assert.equal(run({ expenses: [typed] }).byLine.Housing.bills[0].paid.length, 1)
  for (const other of [
    { ...typed, description: 'Yaka' }, { ...typed, amount: 60000 }, { ...typed, date: '2026-12-20' }, { ...typed, category: 'Other' },
  ]) assert.equal(run({ expenses: [other] }).toPay, 750000)
  // One payment covers one bill.
  assert.equal(run({ bills: [bill(), bill({ id: 'b2' })], expenses: [typed] }).toPay, 750000)
})

test('overdue bills count now, not in past or future months', () => {
  const late = bill({ anchor_date: '2026-11-05', next_due: '2026-11-05' })
  assert.equal(run({ bills: [late] }).toPay, 1500000)
  assert.equal(run({ bills: [late], at: '2026-11-10' }).toPay, 0)
  assert.equal(run({ bills: [late], at: '2027-01-10' }).toPay, 750000)
})

test('weekly bills count every time they fall due; quarter and year views add up', () => {
  const weekly = bill({ frequency: 'weekly', amount: 10000, anchor_date: '2026-12-11', next_due: '2026-12-11' })
  assert.equal(run({ bills: [weekly] }).toPay, 30000)
  assert.equal(run({ view: 'year', at: '2027-03-01' }).toPay, 750000 * 12)
})

test('paused bills and income don’t count', () => {
  assert.deepEqual(run({ bills: [bill({ active: false }), bill({ kind: 'income' })] }), { byLine: {}, toPay: 0 })
})

test('warns when bills average more than the line, whatever the view', () => {
  const lines = [{ category: 'Housing', amount: 600000 }]
  assert.equal(run({ lines }).byLine.Housing.short, 150000)
  assert.equal(run({ lines, view: 'week' }).byLine.Housing.short, 150000)
  // A yearly bill set aside monthly isn't a shortfall in the month it lands.
  const yearly = bill({ frequency: 'yearly', amount: 1200000 })
  const spread = run({ bills: [yearly], lines: [{ category: 'Housing', amount: 100000 }] }).byLine.Housing
  assert.equal(spread.short, 0)
  assert.equal(spread.lumpy, true)
})

test('raising a line covers its bills in the line’s own period', () => {
  for (const period of ['week', 'month', 'quarter', 'year']) {
    const line = { category: 'Housing', period, period_amount: amountToCover(period, 750000) }
    assert.equal(run({ lines: [line] }).byLine.Housing.short, 0, period)
  }
  assert.equal(amountToCover('month', 750000), 750000)
})

test('offers a line that fits the bills without one', () => {
  const one = lineForBills('Rent', [bill()])
  assert.deepEqual([one.period, one.period_amount, one.type], ['month', 750000, 'fixed'])
  const fees = lineForBills('School', [bill({ frequency: 'quarterly', amount: 900000, next_due: '2027-02-01' })])
  assert.deepEqual([fees.period, fees.timing, fees.due_months], ['quarter', 'due', [2, 5, 8, 11]])
  assert.equal(monthlyAverage(lineForBills('Home', [bill(), bill({ amount: 50000 })])), 800000)

  const rows = withoutLine([{ category: 'Fun', spent: 9000 }], [bill({ category: 'Rent' }), bill()], budget)
  assert.deepEqual(rows.map((r) => [r.category, r.spent, r.bills.length]), [['Rent', 0, 1], ['Fun', 9000, 0]])
})

test('the Bills page sees each line’s plan, spending and what’s to pay', () => {
  const lines = [{ category: 'Water', amount: 50000, type: 'fixed' }, ...budget, { category: 'Food', amount: 1, type: 'variable' }]
  const expenses = [
    { id: '1', date: '2026-12-03', category: 'Housing', amount: 20000, description: 'Bulb' },
    { id: '2', date: '2026-11-03', category: 'Housing', amount: 99999, description: 'Last month' },
  ]
  const range = periodRange('month', '2026-12-10')
  const { byLine } = billsByLine({ bills: [bill(), bill({ id: 'tv', category: 'TV' })], budget: lines, expenses, range, today: '2026-12-10' })
  assert.deepEqual(
    budgetForBills({ budget: lines, byLine, expenses, range }).map((r) => [r.category, r.planned, r.spent, r.toPay, r.count, Boolean(r.line)]),
    [['Housing', 800000, 20000, 750000, 1, true], ['TV', 0, 0, 750000, 1, false], ['Water', 50000, 0, 0, 0, true]],
  )
})

test('paying ahead is logged today, paying late on the due date', () => {
  const today = new Date(2026, 11, 10)
  assert.equal(paidOn({ next_due: '2026-12-20' }, today), '2026-12-10')
  assert.equal(paidOn({ next_due: '2026-12-01' }, today), '2026-12-01')
})
