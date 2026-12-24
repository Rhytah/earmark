import { test } from 'node:test'
import assert from 'node:assert/strict'
import { customShareTotals, equalShares, settlePlan, splitPayload, splitStateFrom } from './settleUp.js'

test('two people: the one who owes pays the other', () => {
  assert.deepEqual(settlePlan([{ user_id: 'a', net: 15000 }, { user_id: 'b', net: -15000 }]), [
    { from: 'b', to: 'a', amount: 15000 },
  ])
})

test('settled up gives no payments', () => {
  assert.deepEqual(settlePlan([{ user_id: 'a', net: 0.4 }, { user_id: 'b', net: -0.4 }]), [])
  assert.deepEqual(settlePlan([]), [])
})

test('three people need at most two payments', () => {
  const plan = settlePlan([
    { user_id: 'a', net: 30000 },
    { user_id: 'b', net: -10000 },
    { user_id: 'c', net: -20000 },
  ])
  assert.deepEqual(plan, [
    { from: 'c', to: 'a', amount: 20000 },
    { from: 'b', to: 'a', amount: 10000 },
  ])
})

test('payments always clear every balance', () => {
  const balances = [
    { user_id: 'a', net: 12345.6 },
    { user_id: 'b', net: -7000 },
    { user_id: 'c', net: 4000 },
    { user_id: 'd', net: -9345.6 },
  ]
  const left = Object.fromEntries(balances.map((b) => [b.user_id, Math.round(b.net)]))
  for (const p of settlePlan(balances)) {
    left[p.from] += p.amount
    left[p.to] -= p.amount
  }
  for (const v of Object.values(left)) assert.ok(Math.abs(v) <= 1, `left over ${v}`)
})

test('equal shares add up to the amount', () => {
  assert.deepEqual(equalShares(10000, ['a', 'b', 'c']), { a: 3334, b: 3333, c: 3333 })
  assert.deepEqual(equalShares(100, []), {})
})

test('custom share totals ignore blanks and report the difference', () => {
  assert.deepEqual(customShareTotals({ a: '6,000', b: '', c: '3000' }, 10000), {
    shares: { a: 6000, c: 3000 },
    total: 9000,
    diff: 1000,
  })
})

test('split payload: custom shares must add up', () => {
  const state = { paid_by: null, mode: 'custom', shares: { a: '4000', b: '5000' } }
  assert.equal(splitPayload(state, 10000, { userId: 'a' }).error, 'The shares must add up to the amount')
  assert.deepEqual(splitPayload({ ...state, shares: { a: '4000', b: '6000' } }, 10000, { userId: 'a' }), {
    paid_by: null,
    split: { mode: 'custom', shares: { a: 4000, b: 6000 } },
  })
})

test('split payload: paying yourself is stored as no payer; an unchanged equal split keeps its members', () => {
  const initial = { split: { mode: 'equal', members: ['a', 'b'] }, paid_by: 'b' }
  assert.deepEqual(splitPayload(splitStateFrom(initial), 500, { userId: 'a', initial }), {
    paid_by: 'b',
    split: { mode: 'equal', members: ['a', 'b'] },
  })
  assert.deepEqual(splitPayload({ paid_by: 'a', mode: 'equal', shares: {} }, 500, { userId: 'a' }), {
    paid_by: null,
    split: { mode: 'equal' },
  })
})
