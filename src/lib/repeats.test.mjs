import test from 'node:test'
import assert from 'node:assert/strict'
import { draftItem, findRepeat, findRepeats } from './repeats.js'
import { recordedEntries } from './statementMatch.js'

let n = 0
const exp = (date, description, amount, more = {}) => ({ id: `x${n++}`, date, description, amount, category: 'Misc', payment_method: 'Card', ...more })
const entries = (expenses, more = {}) => recordedEntries({ expenses, ...more })
const item = (date, text, amount, more = {}) => ({ date, text, amounts: [amount], category: 'Food', ...more })

test('a receipt for something typed in by hand is the same purchase', () => {
  const typed = entries([exp('2026-12-12', 'Groceries', 84_700)])
  assert.equal(findRepeat(item('2026-12-12', 'CARREFOUR OASIS', 84_700), typed).label, 'Groceries')
  assert.equal(findRepeat(item('2026-12-13', 'CARREFOUR OASIS', 84_700), typed), null)
  assert.equal(findRepeat(item('2026-12-12', 'CARREFOUR OASIS', 84_800), typed), null)
})

test('a receipt saved item by item is found by its total', () => {
  const scanned = entries([
    exp('2026-12-12', 'Milk · Quality', 30_000, { receipt_path: 'a' }),
    exp('2026-12-12', 'Rice · Quality', 60_000, { receipt_path: 'a' }),
  ])
  assert.equal(findRepeat(item('2026-12-14', 'Quality supermarket', 90_000), scanned).label, 'Receipt, 2 items')
})

test('a statement line can carry a later date when the name agrees', () => {
  const added = entries([exp('2026-12-14', 'Shell Nakawa', 100_000)])
  assert.ok(findRepeat(item('2026-12-12', 'Fuel at Shell', 100_000), added))
  assert.equal(findRepeat(item('2026-12-07', 'Fuel at Shell', 100_000), added), null)
})

test('small everyday amounts are not flagged unless the name or category agrees that day', () => {
  const boda = entries([exp('2026-12-12', 'Boda to work', 5_000, { category: 'Transport' })])
  assert.equal(findRepeat(item('2026-12-12', 'Rolex', 5_000), boda), null)
  assert.equal(findRepeat(item('2026-12-13', 'Boda to work', 5_000), boda), null)
  assert.ok(findRepeat(item('2026-12-12', 'Boda', 5_000), boda))
  assert.ok(findRepeat(item('2026-12-12', 'Ride', 5_000, { category: 'Transport' }), boda))
})

test('references settle it both ways', () => {
  const sent = entries([exp('2026-12-12', 'Jane · Ref MP12345678', 50_000)])
  assert.ok(findRepeat(item('2026-12-12', 'Jane · Ref MP12345678', 50_000), sent))
  assert.equal(findRepeat(item('2026-12-12', 'Jane · Ref MP99999999', 50_000), sent), null)
})

test('savings logged again as an expense are found all month', () => {
  const saved = entries([], {
    investments: [{ id: 1, date: '2026-12-02', asset: 'Sanlam', tx_type: 'deposit', amount: 200_000 }],
    contributions: [{ id: 2, date: '2026-12-03', amount: 50_000, savings_goals: { name: 'School fees' } }],
  })
  assert.equal(findRepeat(item('2026-12-28', 'Policy premium', 200_000, { saved: true }), saved).type, 'investment')
  assert.equal(findRepeat(item('2026-12-28', 'School fees', 50_000), saved).type, 'saving')
  assert.equal(findRepeat(item('2026-12-28', 'Shoes', 50_000), saved), null)
  assert.equal(findRepeat(item('2026-12-28', 'Sanlam', 200_000, { direction: 'in' }), saved), null)
})

test('one entry answers for one item, the closest', () => {
  const recorded = entries([exp('2026-12-12', 'Shell', 100_000)])
  const found = findRepeats([{ id: 'a', ...item('2026-12-11', 'Shell', 100_000) }, { id: 'b', ...item('2026-12-12', 'Shell', 100_000) }], recorded)
  assert.deepEqual([...found.keys()], ['b'])
})

test('a bill paid late still matches the expense typed in for it', () => {
  const typed = entries([exp('2026-12-09', 'Rent December', 800_000)])
  assert.ok(findRepeat(item('2026-12-01', 'Rent', 800_000, { within: 10 }), typed))
  assert.equal(findRepeat(item('2026-12-01', 'Rent', 800_000), typed), null)
})

test('message drafts match with or without the fee; skipped and interest ones never do', () => {
  const draft = { id: 1, kind: 'expense', date: '2026-12-12', amount: '50,000', description: 'Jane', category: 'Family', tx: { fee: 500 } }
  assert.ok(findRepeat(draftItem(draft), entries([exp('2026-12-12', 'Sent to Jane', 50_500)])))
  assert.ok(findRepeat(draftItem(draft), entries([exp('2026-12-12', 'Sent to Jane', 50_000)])))
  assert.equal(draftItem({ ...draft, kind: 'skip' }), null)
  assert.equal(draftItem({ ...draft, kind: 'investment', investment: { asset: 'Sanlam', tx_type: 'dividend' } }), null)
})
