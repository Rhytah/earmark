import test from 'node:test'
import assert from 'node:assert/strict'
import { monthIncomeView } from './income.js'
import { buildEarningsAllocationReport } from './earningsAllocation.js'

const settings = { salary: 3000000, extra_income: [{ id: 'x', label: 'Tutoring', amount: 200000 }], budget: [{ category: 'Food', amount: 400000, type: 'variable' }] }
const pay = (source, amount) => ({ source, amount, date: '2027-01-02' })

test('expected income is not money to spend until it is logged', () => {
  const none = monthIncomeView(settings, [])
  assert.deepEqual([none.basis, none.total, none.hasLogged], [0, 3200000, false])
  // One source landing doesn't bring the others with it.
  assert.equal(monthIncomeView(settings, [pay('Tutoring', 200000)]).basis, 200000)
  assert.equal(monthIncomeView(settings, [pay('Carried over', 50000)]).basis, 50000)
})

test('reports count logged income only, and keep targets on the expected amount', () => {
  const run = (incomeEntries) =>
    buildEarningsAllocationReport({ settings, incomeEntries, expenses: [{ category: 'Food', amount: 100000, date: '2027-01-03' }], focusMonth: '2027-01' })
  const none = run([])
  assert.deepEqual([none.income, none.remaining, none.envelopeTargets.needs, none.incomeSource], [0, -100000, 1600000, 'expected'])
  assert.ok(none.insights.some((t) => t.includes('no income logged to cover it')))
  const paid = run([pay('Salary', 1000000)])
  assert.deepEqual([paid.income, paid.remaining, paid.envelopeTargets.needs], [1000000, 900000, 500000])
})
