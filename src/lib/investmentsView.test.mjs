import test from 'node:test'
import assert from 'node:assert/strict'
import { monthFlows, portfolioView, txFlows } from './investmentsView.js'

test('buying counts as money you put in, selling as money taken out', () => {
  assert.deepEqual(txFlows({ tx_type: 'buy', amount: -500 }), { putIn: 500, earned: 0, takenOut: 0, fees: 0 })
  assert.deepEqual(txFlows({ tx_type: 'sell', amount: 200 }), { putIn: 0, earned: 0, takenOut: 200, fees: 0 })
})

test('statement breakdown columns win over the row type', () => {
  const f = txFlows({ tx_type: 'deposit', amount: 1150, deposit_amount: 1000, interest_amount: 200, withholding_tax_amount: 50 })
  assert.deepEqual(f, { putIn: 1000, earned: 200, takenOut: 0, fees: 50 })
})

test('worth comes from the latest statement balance when there is one', () => {
  const { holdings, total } = portfolioView([
    { asset: 'Sanlam Income Fund', tx_type: 'deposit', amount: 100000, date: '2026-01-05' },
    { asset: 'Sanlam Income Fund', tx_type: 'deposit', amount: 100000, date: '2026-02-05', balance_amount: 230000 },
  ])
  assert.equal(holdings.length, 1)
  assert.equal(holdings[0].value, 230000)
  assert.equal(holdings[0].growth, 30000)
  assert.equal(Math.round(holdings[0].growthPct), 15)
  assert.equal(holdings[0].fromStatement, true)
  assert.equal(total.allFromStatements, true)
})

test('without a balance, worth is estimated from what was logged', () => {
  const { holdings, total } = portfolioView([
    { asset: 'Stanbic Unit Trust', tx_type: 'deposit', amount: 300000, date: '2026-03-01' },
    { asset: 'Stanbic Unit Trust', tx_type: 'dividend', amount: 12000, date: '2026-03-30' },
    { asset: 'Stanbic Unit Trust', tx_type: 'withdrawal', amount: -50000, date: '2026-04-02' },
    { asset: 'Stanbic Unit Trust', tx_type: 'fee', amount: -2000, date: '2026-04-02' },
  ])
  const h = holdings[0]
  assert.equal(h.value, 260000)
  assert.equal(h.netPutIn, 250000)
  assert.equal(h.growth, 10000)
  assert.equal(h.fromStatement, false)
  assert.equal(total.allFromStatements, false)
})

test('month flows add up each kind', () => {
  const f = monthFlows([
    { tx_type: 'deposit', amount: 100 },
    { tx_type: 'buy', amount: -50 },
    { tx_type: 'dividend', amount: 7 },
  ])
  assert.deepEqual(f, { putIn: 150, earned: 7, takenOut: 0, fees: 0 })
})

test('investmentDelta treats a purchase as money going in', async () => {
  const { investmentDelta } = await import('./investmentsView.js')
  assert.equal(investmentDelta({ tx_type: 'buy', amount: -500 }), 500)
  assert.equal(investmentDelta({ tx_type: 'sell', amount: 200 }), -200)
  assert.equal(investmentDelta({ tx_type: 'fee', amount: -10 }), -10)
})
