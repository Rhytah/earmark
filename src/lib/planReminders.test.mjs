import test from 'node:test'
import assert from 'node:assert/strict'
import { trackBudgetItems } from './budgetItems.js'
import { noteForToday, planNotes, planReminderPrefs, refillsDue, savingsToGo } from './planReminders.js'

const config = planReminderPrefs({})
const item = (name, lasts, unit) => ({ id: name, name, qty: 1, unit: 'kg', lasts, lasts_unit: unit, price: 0 })
const budget = [
  { category: 'Food', amount: 300000, type: 'variable', items: [item('Sugar', 10, 'day'), item('Rice', 10, 'day'), item('Salt', 1, 'month')] },
  { category: 'Emergency', amount: 200000, type: 'savings' },
  { category: 'School', amount: 100000, type: 'savings', months: { '2026-12': 0 } },
]
const buy = (description, date) => ({ id: description + date, date, category: 'Food', description: `${description} 1kg`, amount: 1 })
const on = (rows, today) => trackBudgetItems(budget, rows, today)
const now = new Date(2026, 11, 10, 8)
const brief = (notes) => notes.map((n) => [`${n.at.getMonth() + 1}/${n.at.getDate()}`, n.title])

test('savings to go: what is planned this month and not set aside', () => {
  const rows = savingsToGo({ budget, month: '2026-12', expenses: [{ category: 'Emergency', amount: 50000 }], moves: [{ line: 'Emergency', net: 30000 }] })
  assert.deepEqual(rows, [{ category: 'Emergency', planned: 200000, done: 80000, left: 120000 }])
  assert.deepEqual(savingsToGo({ budget, month: '2026-12', moves: [{ line: 'Emergency', net: 200000 }] }), [])
})

test('phones: the day before and the day it runs out, items together', () => {
  const rows = on([buy('Sugar', '2026-12-05'), buy('Rice', '2026-12-05')], '2026-12-10')
  assert.deepEqual(brief(planNotes({ rows, config: { ...config, savings: false }, now })), [
    ['12/14', '2 items run out tomorrow'],
    ['12/15', '2 items run out today'],
  ])
  assert.deepEqual(planNotes({ rows, config: { ...config, savings: false, refills: false }, now }), [])
})

test('phones: savings on your day, this month if some is left, and next month', () => {
  const toGo = savingsToGo({ budget, month: '2026-12' })
  assert.deepEqual(brief(planNotes({ budget, toGo, config, now })), [['12/28', 'UGX 200,000 to set aside'], ['1/28', 'UGX 300,000 to set aside']])
  assert.deepEqual(brief(planNotes({ budget, toGo: [], config, now })), [['1/28', 'UGX 300,000 to set aside']])
  assert.deepEqual(brief(planNotes({ budget, toGo, config, now: new Date(2026, 11, 30) })), [['1/28', 'UGX 300,000 to set aside']])
})

test('browser: what ran out lately, else savings on the day', () => {
  const out = on([buy('Sugar', '2026-11-30')], '2026-12-10')
  assert.deepEqual(refillsDue(out).map((r) => r.item.name), ['Sugar'])
  assert.equal(noteForToday({ rows: out, config, now }).route, '/budget')
  // Stopped buying it long ago: no daily nagging.
  assert.equal(noteForToday({ rows: on([buy('Sugar', '2026-10-01')], '2026-12-10'), config, now }), null)
  const toGo = savingsToGo({ budget, month: '2026-12' })
  assert.equal(noteForToday({ toGo, config, now }), null)
  assert.equal(noteForToday({ toGo, config, now: new Date(2026, 11, 28) }).route, '/goals')
})

test('reminder settings are on by default and keep to days every month has', () => {
  assert.deepEqual([config.refills, config.savings, config.savings_day], [true, true, 28])
  const own = planReminderPrefs({ refills: false, savings_day: 31 })
  assert.deepEqual([own.refills, own.savings_day], [false, 28])
})
