import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildYearWrapped, wrappedYear } from './yearWrapped.js'

const settings = {
  emergency_category: 'Emergency fund',
  investments_category: 'Investments',
  budget: [{ category: 'Groceries', type: 'variable' }, { category: 'Investments', type: 'savings' }],
}
const today = new Date(2026, 11, 29)
const e = (date, amount, category = 'Groceries', description = '') => ({ date, amount, category, description })
const month = (m, amount) => e(`2026-${String(m).padStart(2, '0')}-10`, amount)
const wrap = (expenses, more = {}) => buildYearWrapped({ expenses, settings, year: 2026, today, ...more })

test('tells this year in December and last year after that', () => {
  assert.equal(wrappedYear(new Date(2026, 11, 1)), 2026)
  assert.equal(wrappedYear(new Date(2027, 0, 1)), 2026)
  assert.equal(wrappedYear(new Date(2026, 10, 30)), 2025)
})

test('needs ten expenses', () => {
  const nine = Array.from({ length: 9 }, (_, i) => month(i + 1, 1000))
  assert.equal(wrap(nine).hasData, false)
  assert.equal(wrap([...nine, month(10, 1000)]).hasData, true)
  assert.equal(wrap([]).hasData, false)
})

test('counts only this year, up to today', () => {
  const rows = Array.from({ length: 10 }, (_, i) => month(i + 1, 1000))
  const r = wrap([...rows, e('2025-12-31', 5000), e('2026-12-31', 5000), e('2027-01-01', 5000)])
  assert.equal(r.total, 10_000)
  assert.equal(r.count, 10)
  assert.equal(r.inProgress, true)
})

test('money set aside is not spending, wherever it was recorded', () => {
  const rows = Array.from({ length: 10 }, (_, i) => month(i + 1, 1000))
  const r = wrap([...rows, e('2026-03-01', 50_000, 'Investments')], {
    transactions: [
      { id: 1, date: '2026-04-01', asset: 'Unit trust', tx_type: 'deposit', amount: 30_000 },
      { id: 2, date: '2025-04-01', asset: 'Unit trust', tx_type: 'deposit', amount: 99_000 },
    ],
    goals: [{ name: 'Phone', savings_contributions: [{ id: 3, date: '2026-05-01', amount: 20_000 }] }],
  })
  assert.equal(r.total, 10_000)
  assert.equal(r.setAside, 100_000)
  assert.equal(r.biggest.amount, 1000)
})

test('the quietest month skips the first and the unfinished one', () => {
  const rows = [month(6, 100), month(7, 900), month(8, 5000), month(9, 700), month(10, 800), month(12, 50)]
  const r = wrap([...rows, ...Array(5).fill(month(8, 1000))])
  assert.equal(r.topMonth.month, 7)
  assert.equal(r.topMonth.spent, 10_000)
  assert.equal(r.quietMonth.month, 8)
})

test('finds the favourite, the busiest weekday and the longest streak', () => {
  const boda = ['2026-05-04', '2026-05-05', '2026-05-06', '2026-05-11'].map((d) => e(d, 5000, 'Transport', 'Boda to work'))
  const rest = ['2026-05-18', '2026-05-25', '2026-06-01', '2026-06-08', '2026-06-15', '2026-06-22'].map((d, i) => e(d, 90_000, 'Groceries', 'abcdef'[i].repeat(4)))
  const r = wrap([...boda, ...rest])
  assert.deepEqual(r.favourite, { name: 'Boda to work', count: 4, amount: 20_000 })
  assert.deepEqual(r.weekday, { day: 1, count: 8 })
  assert.equal(r.streak, 3)
  assert.equal(r.daysLogged, 10)
  assert.deepEqual(r.categories.map((c) => [c.category, c.pct]), [['Groceries', 96], ['Transport', 4]])
})
