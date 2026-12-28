import test from 'node:test'
import assert from 'node:assert/strict'
import { emergencyBalance, findSameMoney, GOALS_LINE, lineForGoal, lineForInvestment, movesInMonth, setAsideMoves, splitMoney, withSetAside } from './setAside.js'

const settings = {
  emergency_category: 'Safety net',
  investments_category: 'Investments',
  budget: [
    { category: 'Food', type: 'variable' },
    { category: 'Safety net', type: 'savings' },
    { category: 'Investments', type: 'savings' },
  ],
}
const withLines = (...names) => ({ ...settings, budget: [...settings.budget, ...names.map((category) => ({ category, type: 'savings' }))] })
const tx = (id, asset, tx_type, amount, o = {}) => ({ id, asset, tx_type, amount, date: '2026-12-10', ...o })
const goal = (name, ...cs) => ({ id: name, name, savings_contributions: cs.map((c, i) => ({ id: `${name}${i}`, date: '2026-12-12', ...c })) })

test('emergency fund, policy and goal money each leave once and land in their own line', () => {
  const moves = setAsideMoves({
    transactions: [tx(1, 'Anything', 'deposit', 100, { source: 'emergency_fund' }), tx(2, 'Sanlam', 'deposit', 200), tx(3, 'Shares', 'buy', -50)],
    goals: [goal('School fees', { amount: 30 })],
    settings,
  })
  const money = splitMoney({ expenses: [{ category: 'Food', amount: 500 }], moves, settings })
  assert.deepEqual([money.spent, money.setAside, money.used], [500, 380, 880])
  assert.deepEqual(withSetAside({ Food: 500 }, moves), { Food: 500, 'Safety net': 100, Investments: 250, [GOALS_LINE]: 30 })
})

test('money taken out comes back; interest and fees change nothing', () => {
  const moves = setAsideMoves({
    transactions: [tx(1, 'Sanlam', 'deposit', 200), tx(2, 'Sanlam', 'withdrawal', -150), tx(3, 'Sanlam', 'dividend', 40), tx(4, 'Sanlam', 'fee', -5)],
    goals: [goal('Phone', { amount: 80 }, { amount: -80 })],
    settings,
  })
  assert.equal(splitMoney({ moves, settings }).setAside, 50)
  // Taken from earlier months' savings: Left to spend goes up, the line stops at zero.
  const out = setAsideMoves({ transactions: [tx(5, 'Sanlam', 'withdrawal', -90)], settings })
  assert.equal(splitMoney({ moves: out, settings }).used, -90)
  assert.deepEqual(withSetAside({ Food: 5 }, out), { Food: 5 })
})

test('statement rows use their own breakdown', () => {
  const [m] = setAsideMoves({ transactions: [tx(1, 'Sanlam', 'deposit', 999, { deposit_amount: 100, interest_amount: 9, withdrawal_amount: 30 })], settings })
  assert.equal(m.net, 70)
})

test('older savings expenses count once, as set aside', () => {
  const expenses = [{ category: 'Safety net', amount: 100 }, { category: 'Food', amount: 20 }]
  const moves = setAsideMoves({ goals: [goal('Phone', { amount: 100, expense_id: 'e1' })], settings })
  assert.equal(moves.length, 0)
  assert.deepEqual([splitMoney({ expenses, moves, settings }).spent, splitMoney({ expenses, moves, settings }).setAside], [20, 100])
})

test('goals and policies find the savings line named after them', () => {
  assert.equal(lineForGoal({ name: 'School fees 2027' }, withLines('Trips', 'School fees')), 'School fees')
  assert.equal(lineForGoal({ name: 'Phone' }, withLines('Trips', 'Savings')), 'Savings')
  assert.equal(lineForGoal({ name: 'Phone' }, withLines('Trips')), 'Trips')
  assert.equal(lineForGoal({ name: 'Phone' }, withLines('Trips', 'Land')), GOALS_LINE)
  assert.equal(lineForGoal({ name: 'Emergency money' }, settings), 'Safety net')
  assert.equal(lineForInvestment({ asset: 'Prudential policy 12' }, withLines('Prudential')), 'Prudential')
  assert.equal(lineForInvestment({ asset: 'Sanlam' }, withLines('Prudential')), 'Investments')
  assert.equal(lineForInvestment({ asset: 'Sanlam emergency trust' }, settings), 'Investments')
})

test('a month only holds its own moves', () => {
  const moves = setAsideMoves({ transactions: [tx(1, 'A', 'deposit', 1), tx(2, 'A', 'deposit', 2, { date: '2026-11-30' })], settings })
  assert.deepEqual(movesInMonth(moves, '2026-11').map((m) => m.net), [2])
})

test('emergency balance adds only what moved after the last balance entered', () => {
  const transactions = [
    tx(1, 'x', 'deposit', 100, { source: 'emergency_fund', created_at: '2026-12-01T00:00:00Z' }),
    tx(2, 'Safety net', 'withdrawal', -30, { created_at: '2026-12-20T00:00:00Z' }),
    tx(3, 'Sanlam', 'deposit', 999, { created_at: '2026-12-20T00:00:00Z' }),
  ]
  assert.equal(emergencyBalance({ transactions, settings }), 70)
  assert.equal(emergencyBalance({ snapshot: { emergency_balance: 500, updated_at: '2026-12-10T00:00:00Z' }, transactions, settings }), 470)
})

test('spots the same money recorded twice', () => {
  const moves = setAsideMoves({ transactions: [tx(1, 'Sanlam', 'deposit', 200)], settings })
  const expenses = [{ category: 'Investments', description: 'Policy premium', amount: 90, date: '2026-12-11' }, { category: 'Food', amount: 70, date: '2026-12-11' }]
  const find = (o) => findSameMoney({ date: '2026-12-13', expenses, moves, settings, ...o })
  assert.equal(find({ amount: 200 }).what, 'saving')
  assert.equal(find({ amount: 200, out: true }), null)
  assert.equal(find({ amount: 200, date: '2026-12-25' }), null)
  assert.equal(find({ amount: 200, date: '2026-12-25', place: 'Sanlam' }).what, 'saving')
  assert.equal(find({ amount: 200, date: '2027-01-10', place: 'Sanlam' }), null)
  assert.equal(find({ amount: 90, date: '2026-12-28' }).what, 'expense')
  assert.equal(find({ amount: 90 }).name, 'Policy premium')
  assert.equal(find({ amount: 70 }), null)
})
