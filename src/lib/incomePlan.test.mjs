import test from 'node:test'
import assert from 'node:assert/strict'
import { amountForMonth, amountForRange, budgetForMonth, periodRange } from './budgetPeriods.js'
import { applyPlan, hasOwnPlan, incomeChange, incomeForRange, incomeFromNowOn, projectedIncome, suggestPlan, usualPlan, usualSpending } from './incomePlan.js'

const settings = { salary: 1000000, extra_income: [{ id: 'x1', label: 'Tutoring', amount: 200000 }] }
const pay = (source, amount, date = '2026-12-05') => ({ source, amount, date })
const now = { month: '2026-12', currentMonth: '2026-12' }
const budget = [
  { category: 'Rent', amount: 400000, type: 'fixed' },
  { category: 'Food', amount: 300000, type: 'variable' },
  { category: 'Fun', amount: 200000, type: 'variable' },
  { category: 'Emergency', amount: 200000, type: 'savings' },
  { category: 'School', amount: 100000, type: 'savings' },
]
const after = (p) => Object.fromEntries(p.rows.map((r) => [r.line.category, r.after]))

test('pay that has not arrived yet is not a drop', () => {
  assert.equal(incomeChange(settings, [pay('Salary', 1000000)], now), null)
  assert.equal(incomeChange(settings, [], now), null)
  assert.equal(projectedIncome(settings, [pay('Salary', 1000000)], now).projected, 1200000)
  // Once the month is over, what never came counts.
  assert.equal(incomeChange(settings, [pay('Salary', 1000000)], { month: '2026-12', currentMonth: '2027-01' }).diff, -200000)
})

test('notices less pay, more pay, and money from somewhere new', () => {
  assert.equal(incomeChange(settings, [pay('Salary', 700000)], now).diff, -300000)
  assert.equal(incomeChange(settings, [pay('salary', 1500000)], now).diff, 500000)
  assert.equal(incomeChange(settings, [pay('Gift', 90000)], now).diff, 90000)
  assert.equal(incomeChange(settings, [pay('Salary', 1005000)], now), null)
  // Salary logged as "Other" is still the salary; a carried leftover isn't income.
  assert.equal(incomeChange(settings, [pay('Other', 1000000)], now), null)
  assert.equal(incomeChange(settings, [pay('Salary', 1000000), pay('Carried over', 300000)], now), null)
  assert.equal(incomeChange({ salary: 0 }, [pay('Salary', 5e5)], now), null)
})

test('less money: unspent everyday plans first, then everyday, then savings, never bills', () => {
  const plan = (income, o = {}) => suggestPlan({ budget, month: '2026-12', scope: 'month', income, diff: income - 1200000, usual: { Food: 200000, Fun: 200000 }, ...o })
  assert.deepEqual(after(plan(1120000)), { Rent: 400000, Food: 220000, Fun: 200000, Emergency: 200000, School: 100000 })
  const deeper = plan(1000000)
  assert.equal(deeper.planned, 1000000)
  assert.equal(after(deeper).Emergency, 200000)
  const deepest = plan(700000)
  assert.equal(deepest.planned, 700000)
  assert.deepEqual([after(deepest).Rent, after(deepest).Food, after(deepest).Fun], [400000, 150000, 100000])
  assert.equal(plan(500000).short, 150000)
})

test('a month never plans less than is already spent', () => {
  const p = suggestPlan({ budget, month: '2026-12', scope: 'month', income: 700000, diff: -500000, spent: { Food: 290000, Emergency: 200000 } })
  assert.equal(after(p).Food, 290000)
  assert.equal(after(p).Emergency, 200000)
  assert.equal(p.short, 290000)
})

test('nothing changes when the plan still fits', () => {
  const p = suggestPlan({ budget, month: '2026-12', scope: 'month', income: 1250000, diff: -100000 })
  assert.equal(p.planned, 1200000)
})

test('more money goes to savings and leaves the rest alone', () => {
  const p = suggestPlan({ budget, month: '2026-12', scope: 'month', income: 1301000, diff: 101000, extraLines: ['Emergency', 'School', 'Missing'] })
  assert.deepEqual(after(p), { Rent: 400000, Food: 300000, Fun: 200000, Emergency: 250000, School: 151000 })
  // A plan that was already over income is caught up first.
  assert.equal(suggestPlan({ budget, month: '2026-12', scope: 'month', income: 1150000, diff: 100000, extraLines: ['School'] }).planned, 1200000)
})

test('a one-month plan only touches that month', () => {
  const next = applyPlan(budget, { Rent: 400000, Food: 220000 }, { month: '2026-12', scope: 'month' })
  assert.equal(amountForMonth(next[1], '2026-12'), 220000)
  assert.equal(amountForMonth(next[1], '2027-01'), 300000)
  assert.equal(budgetForMonth(next, '2026-12')[1].amount, 220000)
  assert.equal(next[0], budget[0])
  assert.equal(amountForRange(next[1], periodRange('quarter', '2026-12-05')), 820000)
  assert.equal(hasOwnPlan(next, '2026-12'), true)
  assert.deepEqual(usualPlan(next, '2026-12'), budget)
})

test('a weekly line follows its one-month amount in the week view', () => {
  const [line] = applyPlan([{ category: 'Food', period: 'week', period_amount: 70000, type: 'variable' }], { Food: 155000 }, { month: '2026-12', scope: 'month' })
  assert.equal(amountForRange(line, periodRange('week', '2026-12-09')), 35000)
  assert.equal(amountForRange(line, periodRange('week', '2027-02-10')), 70000)
})

test('from now on changes the usual plan, keeping how often it is planned', () => {
  const start = applyPlan([{ category: 'Food', period: 'week', period_amount: 60000, type: 'variable' }], { Food: 99 }, { month: '2026-12', scope: 'month' })
  const [line] = applyPlan(start, { Food: 130000 }, { month: '2026-12', scope: 'ongoing' })
  assert.deepEqual([line.period, line.period_amount, line.amount, line.months], ['week', 30000, 130000, undefined])
})

test('lasting income is kept by source and adds up to the total', () => {
  const { sources } = projectedIncome(settings, [pay('Salary', 700000), pay('Shop', 50000)], now)
  const same = incomeFromNowOn(settings, sources, 950000)
  assert.equal(same.salary, 700000)
  assert.deepEqual(same.extra_income.map((r) => [r.label, r.amount]), [['Tutoring', 200000], ['Shop', 50000]])
  assert.equal(incomeFromNowOn(settings, sources, 1000000).salary, 750000)
  const low = incomeFromNowOn(settings, sources, 100000)
  assert.equal(low.salary + low.extra_income.reduce((s, r) => s + r.amount, 0), 100000)
})

test('usual spending averages the months that were tracked', () => {
  const e = (date, amount) => ({ date, amount, category: 'Food' })
  assert.deepEqual(usualSpending([e('2026-10-02', 100), e('2026-11-02', 300), e('2026-12-02', 999)], '2026-12'), { Food: 200 })
})

test('budget income follows what was logged, month by month', () => {
  const entries = [pay('Salary', 700000)]
  assert.equal(incomeForRange(settings, entries, periodRange('month', '2026-12-05'), '2026-12'), 900000)
  assert.equal(incomeForRange(settings, entries, periodRange('quarter', '2026-12-05'), '2026-12'), 1200000 * 2 + 900000)
  assert.equal(Math.round(incomeForRange(settings, [], periodRange('week', '2026-12-09'), '2026-12')), Math.round((1200000 * 12) / 52))
})
