import test from 'node:test'
import assert from 'node:assert/strict'
import { checkSplit, leftoverRecords, monthLeftover, shouldOfferLeftover } from './leftover.js'
import { monthIncomeView, sumLoggedIncome } from './income.js'
import { buildMonthReview } from './monthReview.js'

test('leftover matches the dashboard sum: income − spent − put into investments', () => {
  const left = monthLeftover({
    incomeBasis: 1000,
    expenses: [{ amount: 300 }, { amount: 100 }],
    investments: [{ tx_type: 'deposit', amount: 150 }, { tx_type: 'dividend', amount: 20 }, { tx_type: 'buy', amount: -50 }],
  })
  assert.equal(left, 400)
})

test('offered by itself in the first 10 days of the next month, once', () => {
  const base = { fromMonth: '2026-12', leftover: 5000, handled: false }
  assert.equal(shouldOfferLeftover({ ...base, today: new Date(2027, 0, 4) }), true)
  assert.equal(shouldOfferLeftover({ ...base, today: new Date(2027, 0, 11) }), false)
  assert.equal(shouldOfferLeftover({ ...base, today: new Date(2027, 0, 4), handled: true }), false)
  assert.equal(shouldOfferLeftover({ ...base, today: new Date(2027, 0, 4), leftover: 500 }), false)
  assert.equal(shouldOfferLeftover({ ...base, today: new Date(2027, 1, 2) }), false)
})

test('any time when you open a past month, never for this month', () => {
  const today = new Date(2026, 11, 24)
  assert.equal(shouldOfferLeftover({ fromMonth: '2026-10', leftover: 5000, viewing: true, today }), true)
  assert.equal(shouldOfferLeftover({ fromMonth: '2026-12', leftover: 5000, viewing: true, today }), false)
  assert.equal(shouldOfferLeftover({ fromMonth: '2026-10', leftover: 5000, viewing: true, handled: true, today }), false)
})

test('the split cannot be more than the leftover', () => {
  assert.deepEqual(checkSplit(1000, { a: 400, b: '250' }), { assigned: 650, rest: 350, ok: true, error: '' })
  assert.equal(checkSplit(1000, { a: 1200 }).ok, false)
  assert.equal(checkSplit(1000, {}).ok, false)
  assert.equal(checkSplit(0, { a: 5 }).ok, false)
})

test('records: goal and investment dated in the old month, carry-over on the 1st', () => {
  const goals = [{ id: 'g1', name: 'School fees' }, { id: 'g2', name: 'Phone' }]
  const r = leftoverRecords({ fromMonth: '2026-12', intoMonth: '2027-01', amounts: { 'goal:g1': 100, 'goal:g2': 0, invest: 50, carry: 25 }, goals })
  assert.equal(r.contributions.length, 1)
  assert.equal(r.contributions[0].date, '2026-12-31')
  assert.match(r.contributions[0].note, /December/)
  assert.equal(r.investment.date, '2026-12-31')
  assert.equal(r.investment.ref, 'leftover-2026-12')
  assert.equal(r.carry.date, '2027-01-01')
  assert.equal(r.carry.source, 'Carried over')
  // Investments are personal: none from a shared space.
  assert.equal(leftoverRecords({ fromMonth: '2026-12', intoMonth: '2027-01', amounts: { invest: 50 }, spaceId: 's1' }).investment, null)
  // An older month carried into the current one.
  assert.equal(leftoverRecords({ fromMonth: '2026-10', intoMonth: '2026-12', amounts: { carry: 5 } }).carry.date, '2026-12-01')
})

test('carried-over money adds to what you can spend, but not to earnings', () => {
  const entries = [{ source: 'Salary', amount: 1000 }, { source: 'Carried over', amount: 300 }]
  assert.equal(sumLoggedIncome(entries), 1000)
  const view = monthIncomeView({ salary: 2000 }, entries)
  assert.equal(view.basis, 1300)
  assert.equal(view.carried, 300)
  // Nothing logged yet this month: expected salary plus the carry-over, not just the carry-over.
  const early = monthIncomeView({ salary: 2000 }, [{ source: 'Carried over', amount: 300 }])
  assert.equal(early.basis, early.total + 300)
  assert.equal(early.hasLogged, false)
  const review = buildMonthReview({ expenses: [{ amount: 500, category: 'Food' }], prevExpenses: [], income: entries, prevIncome: [] })
  assert.equal(review.income, 1000)
})
