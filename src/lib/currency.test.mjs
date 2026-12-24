import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeCurrencies, originalLabel, ratesFromUgxBase, toStoredAmount } from './currency.js'

test('foreign amounts are stored in UGX with the original kept', () => {
  assert.deepEqual(toStoredAmount('20', 'USD', 3700), { amount: 74000, currency: 'USD', original_amount: 20, fx_rate: 3700 })
  assert.deepEqual(toStoredAmount('5000', 'UGX', 1), { amount: 5000, currency: 'UGX', original_amount: null, fx_rate: null })
  assert.equal(toStoredAmount('1000', 'KES', 28.6).amount, 28600)
})

test('labels only for foreign entries', () => {
  assert.equal(originalLabel({ currency: 'USD', original_amount: 19.5 }), 'USD 19.5')
  assert.equal(originalLabel({ currency: 'UGX', original_amount: null }), null)
})

test('currency list is cleaned', () => {
  assert.deepEqual(
    normalizeCurrencies([{ code: 'usd', rate: 3700 }, { code: 'USD', rate: 1 }, { code: 'UGX', rate: 1 }, { code: 'KES', rate: 0 }]),
    [{ code: 'USD', rate: 3700, updated_at: null }],
  )
})

test('rates from a UGX-based feed', () => {
  assert.deepEqual(ratesFromUgxBase({ rates: { USD: 0.00027, KES: 0.035 } }, ['USD', 'KES', 'EUR']), {
    USD: 3703.7,
    KES: 28.57,
  })
})
