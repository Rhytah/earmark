import { test } from 'node:test'
import assert from 'node:assert/strict'
import { daysUntil, dueDate, dueLabel, groupBills, monthlyEquivalent } from './recurringSchedule.js'

test('monthly due dates clamp to short months without drifting', () => {
  assert.equal(dueDate('2026-01-31', 'monthly', 1), '2026-02-28')
  assert.equal(dueDate('2026-01-31', 'monthly', 2), '2026-03-31')
  assert.equal(dueDate('2027-11-30', 'monthly', 3), '2028-02-29')
})

test('weekly, quarterly and yearly schedules', () => {
  assert.equal(dueDate('2026-12-28', 'weekly', 1), '2027-01-04')
  assert.equal(dueDate('2026-11-30', 'quarterly', 1), '2027-02-28')
  assert.equal(dueDate('2028-02-29', 'yearly', 1), '2029-02-28')
})

test('days until a due date', () => {
  const today = new Date(2026, 11, 24)
  assert.equal(daysUntil('2026-12-24', today), 0)
  assert.equal(daysUntil('2026-12-27', today), 3)
  assert.equal(daysUntil('2026-12-20', today), -4)
  assert.equal(dueLabel(-4), '4 days overdue')
  assert.equal(dueLabel(1), 'Due tomorrow')
})

test('bills are grouped by their own reminder window', () => {
  const today = new Date(2026, 11, 24)
  const g = groupBills(
    [
      { id: 'rent', active: true, next_due: '2026-12-20', remind_days_before: 3 },
      { id: 'yaka', active: true, next_due: '2026-12-26', remind_days_before: 3 },
      { id: 'dstv', active: true, next_due: '2026-12-31', remind_days_before: 3 },
      { id: 'fees', active: true, next_due: '2026-12-31', remind_days_before: 10 },
      { id: 'old', active: false, next_due: '2026-12-01', remind_days_before: 3 },
    ],
    today,
  )
  assert.deepEqual(g.overdue.map((r) => r.id), ['rent'])
  assert.deepEqual(g.soon.map((r) => r.id), ['yaka', 'fees'])
  assert.deepEqual(g.later.map((r) => r.id), ['dstv'])
})

test('monthly equivalent', () => {
  assert.equal(monthlyEquivalent({ amount: 120000, frequency: 'yearly' }), 10000)
  assert.equal(monthlyEquivalent({ amount: 30000, frequency: 'quarterly' }), 10000)
  assert.equal(monthlyEquivalent({ amount: 10000, frequency: 'monthly' }), 10000)
})

import { planBillReminders } from './recurringSchedule.js'

const rent = { name: 'Rent', kind: 'expense', active: true, auto_log: false, frequency: 'monthly', anchor_date: '2026-12-28', period_index: 0, next_due: '2026-12-28', remind_days_before: 3 }

test('reminders: a heads-up and a due-day nudge at 9am for each month in range', () => {
  const plan = planBillReminders([rent], new Date(2026, 11, 20, 12), { horizonDays: 40 })
  assert.deepEqual(plan.map((p) => [p.at.getMonth() + 1, p.at.getDate(), p.at.getHours()]), [
    [12, 25, 9],
    [12, 28, 9],
    [1, 25, 9],
    [1, 28, 9],
  ])
  assert.equal(plan[0].title, 'Rent is due in 3 days')
  assert.equal(plan[1].title, 'Rent is due today')
})

test('reminders: skips times already past, auto-logged items, income and paused ones', () => {
  const plan = planBillReminders(
    [
      rent,
      { ...rent, name: 'DStv', auto_log: true },
      { ...rent, name: 'Salary', kind: 'income' },
      { ...rent, name: 'Gym', active: false },
    ],
    new Date(2026, 11, 26, 12),
    { horizonDays: 10 },
  )
  assert.deepEqual(plan.map((p) => p.title), ['Rent is due today'])
})

test('reminders: bills at the same moment merge, overdue gets one next-morning nudge', () => {
  const water = { ...rent, name: 'Water', remind_days_before: 0 }
  const yaka = { ...rent, name: 'Yaka', next_due: '2026-12-10', anchor_date: '2026-12-10' }
  const plan = planBillReminders([rent, water, yaka], new Date(2026, 11, 27, 12), { horizonDays: 5 })
  assert.equal(plan[0].title, 'Yaka is overdue')
  assert.equal(plan[0].at.getDate(), 28)
  assert.equal(plan[1].title, 'Bills due today')
  assert.match(plan[1].body, /Rent, Water/)
})
