import test from 'node:test'
import assert from 'node:assert/strict'
import { buildDemoData } from './demoData.js'

const today = new Date(2026, 11, 10) // 10 Dec 2026

test('demo data covers three months and nothing after today', () => {
  const d = buildDemoData(today)
  const months = new Set(d.expenses.map((e) => e.date.slice(0, 7)))
  assert.deepEqual([...months].sort(), ['2026-10', '2026-11', '2026-12'])
  assert.ok(d.expenses.every((e) => e.date <= '2026-12-10'))
  assert.ok(d.income.every((e) => e.date <= '2026-12-10'))
  // This month's salary hasn't landed yet on the 10th.
  assert.equal(d.income.filter((e) => e.date.startsWith('2026-12') && e.source === 'Salary').length, 0)
})

test('last month ends with money left, so the leftover step has something to show', () => {
  const d = buildDemoData(today)
  const nov = (rows) => rows.filter((r) => r.date.startsWith('2026-11')).reduce((s, r) => s + r.amount, 0)
  const invested = d.investments.filter((t) => t.date.startsWith('2026-11') && t.tx_type === 'deposit').reduce((s, t) => s + t.amount, 0)
  assert.ok(nov(d.income) - nov(d.expenses) - invested > 100000)
})

test('bills are due on or after today', () => {
  const d = buildDemoData(today)
  assert.ok(d.bills.every((b) => b.next_due >= '2026-12-10' && b.anchor_date === b.next_due))
  assert.equal(d.goals.length, 2)
})
