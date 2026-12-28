import test from 'node:test'
import assert from 'node:assert/strict'
import { buildBudgetView, lineInUse, newCategoryLine, removeLine, renameBudgetReferences, upsertLine } from './budgetEdits.js'
import { periodRange } from './budgetPeriods.js'

const budget = [
  { category: 'Groceries', amount: 400000, type: 'variable' },
  { category: 'Rent', amount: 800000, type: 'fixed' },
  { category: 'Emergency fund', amount: 200000, type: 'savings' },
]

test('upsertLine adds, edits and refuses duplicate names', () => {
  const added = upsertLine(budget, null, { category: ' Transport ', type: 'variable', period: 'week', period_amount: 50000 })
  assert.equal(added.budget.length, 4)
  assert.equal(added.budget[3].category, 'Transport')
  assert.equal(added.budget[3].amount, 216667)

  const edited = upsertLine(budget, 'Groceries', { ...budget[0], category: 'Food', period: 'month', period_amount: 450000 })
  assert.equal(edited.budget[0].category, 'Food')
  assert.equal(edited.budget[0].amount, 450000)
  assert.equal(edited.budget.length, 3)

  assert.match(upsertLine(budget, 'Groceries', { category: 'rent', period_amount: 1 }).error, /already have/)
  assert.match(upsertLine(budget, null, { category: '  ', period_amount: 1 }).error, /name/)
  // Keeping your own name (any case) is fine.
  assert.ok(upsertLine(budget, 'Groceries', { category: 'groceries', period_amount: 1 }).budget)
})

test('removeLine keeps at least one line', () => {
  assert.equal(removeLine(budget, 'rent').budget.length, 2)
  assert.match(removeLine([budget[0]], 'Groceries').error, /at least one/)
})

test('lineInUse explains links to goals and trackers', () => {
  const settings = {
    emergency_category: 'Emergency fund',
    investments_category: 'Investments',
    trackers: [{ label: 'Gym', budget_category: 'Gym' }],
  }
  assert.match(lineInUse(settings, 'emergency fund'), /emergency fund/)
  assert.match(lineInUse(settings, 'Gym'), /Gym/)
  assert.equal(lineInUse(settings, 'Groceries'), null)
})

test('renameBudgetReferences follows a renamed line', () => {
  const s = renameBudgetReferences(
    { emergency_category: 'Emergency fund', investments_category: 'Investments', gym_category: 'Gym', trackers: [{ budget_category: 'Gym' }] },
    'Gym',
    'Fitness',
  )
  assert.equal(s.gym_category, 'Fitness')
  assert.equal(s.trackers[0].budget_category, 'Fitness')
  assert.equal(s.emergency_category, 'Emergency fund')
})

test('buildBudgetView groups lines and totals the view', () => {
  const view = buildBudgetView({
    budget,
    range: periodRange('month', '2026-12-10'),
    spentByCategory: { Groceries: 450000, Rent: 800000, Airtime: 30000 },
    income: 2000000,
  })
  assert.deepEqual(view.groups.map((g) => g.id), ['fixed', 'variable', 'savings'])
  const groceries = view.groups[1].lines[0]
  assert.equal(groceries.over, true)
  assert.equal(groceries.left, -50000)
  assert.equal(view.planned, 1400000)
  assert.equal(view.unplanned, 600000)
  assert.equal(view.spent, 1280000)
  assert.deepEqual(view.offBudget, [{ category: 'Airtime', spent: 30000 }])
})

test('newCategoryLine reuses a line you already have, or makes a monthly one', () => {
  assert.deepEqual(newCategoryLine(budget, { name: ' groceries ' }), { existing: 'Groceries' })

  const { line } = newCategoryLine([{ category: 'Food', color: '#ff8c5a' }], { name: ' Hair & beauty ' })
  assert.equal(line.category, 'Hair & beauty')
  assert.notEqual(line.color, '#ff8c5a')
  const added = upsertLine(budget, null, line).budget.at(-1)
  assert.deepEqual([added.type, added.period, added.amount], ['variable', 'month', 0])

  // An empty name is left for upsertLine to refuse.
  assert.match(upsertLine(budget, null, newCategoryLine(budget, { name: ' ' }).line).error, /name/)
})
