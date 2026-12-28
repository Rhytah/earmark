import test from 'node:test'
import assert from 'node:assert/strict'
import { findInvestmentTwin, matchBill, routeExpense, routeSmsTx, suggestInvestment } from './entryRouter.js'
import { parseSmsMessage } from './smsTransactions.js'

test('investment providers are spotted in a typed expense', () => {
  const s = suggestInvestment({ text: 'Sanlam unit trust top up' })
  assert.equal(s.asset, 'Sanlam')
  assert.equal(s.tx_type, 'deposit')
  assert.equal(s.confidence, 'high')
  assert.equal(suggestInvestment({ text: 'XENO monthly' }).asset, 'XENO')
  assert.equal(suggestInvestment({ text: 'Treasury bill 364 days' }).asset, 'Treasury')
})

test('insurers only count for life or savings cover, not motor or medical', () => {
  assert.equal(suggestInvestment({ text: 'Prudential education plan premium' }).asset, 'Prudential')
  assert.equal(suggestInvestment({ text: 'Britam motor insurance premium' }), null)
  assert.equal(suggestInvestment({ text: 'Jubilee medical cover' }), null)
  assert.equal(suggestInvestment({ text: 'Lunch at Java' }), null)
})

test('the investments budget line is a hint on its own', () => {
  const s = suggestInvestment({ text: 'monthly', category: 'Investments', investmentsCategory: 'Investments' })
  assert.equal(s.confidence, 'medium')
  assert.equal(s.asset, null)
})

test('money from a provider is a withdrawal, or a dividend when it says so', () => {
  assert.equal(suggestInvestment({ text: 'Old Mutual redemption', direction: 'in' }).tx_type, 'withdrawal')
  assert.equal(suggestInvestment({ text: 'Sanlam interest paid', direction: 'in' }).tx_type, 'dividend')
})

test('routeExpense: emergency fund money is set aside, not spent', () => {
  const r = routeExpense({ text: 'December', category: 'Safety net', amount: 1, date: '2026-12-01' }, { emergencyCategory: 'Safety net' })
  assert.deepEqual([r.destination, r.asset, r.tx_type], ['investment', 'Safety net', 'deposit'])
})

test('routeExpense: bills, income and own transfers', () => {
  const bills = [{ id: 'b1', name: 'Rent', kind: 'expense', active: true, next_due: '2026-12-28', amount: 800000 }]
  assert.equal(routeExpense({ text: 'December rent', amount: 800000, date: '2026-12-27' }, { bills }).bill.id, 'b1')
  assert.equal(routeExpense({ text: 'December rent', amount: 200000, date: '2026-12-27' }, { bills }), null)
  assert.equal(routeExpense({ text: 'December rent', amount: 800000, date: '2026-11-01' }, { bills }), null)
  assert.equal(routeExpense({ text: 'Salary for November', amount: 1, date: '2026-12-01' }).destination, 'income')
  assert.equal(routeExpense({ text: 'Moved money to my bank', amount: 1, date: '2026-12-01' }).destination, 'transfer')
  assert.equal(routeExpense({ text: 'Groceries at Shoprite', amount: 1, date: '2026-12-01' }), null)
})

test('matchBill ignores paused and auto-logged-irrelevant kinds', () => {
  const bills = [{ id: 'x', name: 'Salary', kind: 'income', active: true, next_due: '2026-12-28', amount: 1 }]
  assert.equal(matchBill({ text: 'salary', amount: 1, date: '2026-12-28' }, bills), null)
})

test('an SMS paying Sanlam becomes an investment deposit', () => {
  const tx = parseSmsMessage('You have sent UGX 200,000 to SANLAM INVESTMENTS on 10/12/2026. Fee UGX 1,000. ID 123456789', { today: '2026-12-24' })
  const r = routeSmsTx(tx)
  assert.equal(r.asset, 'Sanlam')
  assert.equal(r.tx_type, 'deposit')
  assert.equal(routeSmsTx(parseSmsMessage('You have sent UGX 20,000 to JOHN DOE on 10/12/2026', { today: '2026-12-24' })), null)
})

test('an expense that repeats a logged investment is found', () => {
  const twin = findInvestmentTwin(
    { amount: 200000, date: '2026-12-10' },
    [{ id: 't', tx_type: 'deposit', amount: 200000, date: '2026-12-12' }],
  )
  assert.equal(twin.id, 't')
  assert.equal(findInvestmentTwin({ amount: 200000, date: '2026-12-10' }, [{ tx_type: 'deposit', amount: 200000, date: '2026-12-20' }]), null)
})
