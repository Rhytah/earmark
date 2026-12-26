import test from 'node:test'
import assert from 'node:assert/strict'
import { itemsAfterAiScan } from './receiptFromText.js'

const thirteen = Array.from({ length: 13 }, (_, i) => ({ description: `Item ${i + 1}`, amount: 14000, category: 'Groceries' }))

test('AI items replace what was on screen', () => {
  const out = itemsAfterAiScan({ amount: 186800, items: thirteen }, [{ description: 'Old', amount: 5 }])
  assert.equal(out.items.length, 13)
  assert.equal(out.note, '')
})

test('no AI items: earlier items that fit the total are kept', () => {
  const out = itemsAfterAiScan({ amount: 186800, items: [] }, thirteen)
  assert.equal(out.items, thirteen)
  assert.match(out.note, /kept/)
})

test('no AI items: earlier items above the total are dropped', () => {
  const out = itemsAfterAiScan({ amount: 100000, items: [] }, thirteen)
  assert.deepEqual(out.items, [])
  assert.match(out.note, /Split into items/)
})

test('no items anywhere: says so', () => {
  assert.match(itemsAfterAiScan({ amount: 186800 }).note, /didn't list the items/)
})
