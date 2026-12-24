import test from 'node:test'
import assert from 'node:assert/strict'
import { pickDashboardWin } from './dashboardWins.js'
import { categoryEmoji, DEFAULT_EMOJI } from './categoryEmoji.js'

const today = new Date(2026, 11, 20) // 20 Dec 2026
const lines = [
  { category: 'Groceries', amount: 100, actual: 60, type: 'variable' },
  { category: 'Transport', amount: 50, actual: 50, type: 'fixed' },
]

test('a past month that ended with money left is a confetti win, once per month', () => {
  const win = pickDashboardWin({ month: '2026-11', income: 1000, remaining: 250, today })
  assert.equal(win.id, 'month-closed')
  assert.equal(win.key, 'month-closed:2026-11')
  assert.equal(win.confetti, true)
  assert.match(win.text, /25%/)
  assert.equal(pickDashboardWin({ month: '2026-11', income: 1000, remaining: -5, today }), null)
})

test('every category under its limit from mid-month', () => {
  const expenses = [{ date: '2026-12-20' }]
  const win = pickDashboardWin({ month: '2026-12', income: 1000, remaining: 100, categories: lines, expenses, today })
  assert.equal(win.id, 'all-under')
  assert.match(win.text, /11 days/)
  const early = pickDashboardWin({ month: '2026-12', income: 1000, remaining: 100, categories: lines, expenses, today: new Date(2026, 11, 10) })
  assert.notEqual(early?.id, 'all-under')
  const over = [...lines, { category: 'Fun', amount: 10, actual: 11, type: 'variable' }]
  assert.notEqual(pickDashboardWin({ month: '2026-12', income: 1000, remaining: 100, categories: over, expenses, today })?.id, 'all-under')
  const offBudget = [...lines, { category: 'Other', amount: 0, actual: 5, type: 'unbudgeted' }]
  assert.notEqual(pickDashboardWin({ month: '2026-12', income: 1000, remaining: 100, categories: offBudget, expenses, today })?.id, 'all-under')
})

test('a no-spend day counts only when you have been logging around it', () => {
  const day = new Date(2026, 11, 10)
  const logged = [{ date: '2026-12-08' }, { date: '2026-12-10' }]
  const win = pickDashboardWin({ month: '2026-12', income: 1000, remaining: 500, expenses: logged, today: day })
  assert.equal(win.id, 'no-spend')
  assert.equal(win.key, 'no-spend:2026-12-09')
  assert.equal(win.confetti, false)
  // Spent yesterday → no win.
  assert.equal(pickDashboardWin({ month: '2026-12', income: 1000, remaining: 500, expenses: [...logged, { date: '2026-12-09' }], today: day }), null)
  // Stopped logging days ago → not a win, just a gap.
  assert.equal(pickDashboardWin({ month: '2026-12', income: 1000, remaining: 500, expenses: [{ date: '2026-12-02' }], today: day }), null)
})

test('nothing to celebrate for an empty month or a future month', () => {
  assert.equal(pickDashboardWin({ month: '2026-12', income: 1000, remaining: 1000, expenses: [], today }), null)
  assert.equal(pickDashboardWin({ month: '2027-01', income: 1000, remaining: 1000, expenses: [{ date: '2027-01-01' }], today }), null)
})

test('category emojis: own emoji, then setup wizard, then a guess', () => {
  assert.equal(categoryEmoji('Groceries'), '🛒')
  assert.equal(categoryEmoji('Housing & utilities'), '🏠')
  assert.equal(categoryEmoji('Rent', { emoji: '🏡' }), '🏡')
  assert.equal(categoryEmoji('Boda boda'), '🚌')
  assert.equal(categoryEmoji('Support for parents'), '👨‍👩‍👧')
  assert.equal(categoryEmoji('Business supplies'), '🧾')
  assert.equal(categoryEmoji('UMEME / Yaka'), '⚡')
  assert.equal(categoryEmoji('Sinking fund'), DEFAULT_EMOJI)
  assert.equal(categoryEmoji('Other (not in budget)'), '📦')
  assert.equal(categoryEmoji(''), DEFAULT_EMOJI)
})
