import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compareStatement, recordedEntries } from './statementMatch.js'

let n = 0
const row = (date, description, amount, direction = 'out', ref = '') => ({ id: `r${n++}`, date, description, amount, direction, ref, balance: null })
const exp = (date, description, amount, more = {}) => ({ id: `x${n++}`, date, description, amount, category: 'Misc', payment_method: 'Card', ...more })
const run = (rows, records, opts) => compareStatement(rows, recordedEntries(records), opts)
const names = (list) => list.map((r) => r.description)

test('splits a statement into recorded and missed, with monthly totals', () => {
  const r = run(
    [row('2026-11-02', 'POS SHELL NAKAWA', 100_000), row('2026-11-05', 'UMEME YAKA', 60_000), row('2026-11-28', 'SALARY NOV', 3_000_000, 'in')],
    { expenses: [exp('2026-11-01', 'Fuel', 100_000)], income: [{ id: 1, date: '2026-11-28', amount: 3_000_000, source: 'Salary' }] },
  )
  assert.deepEqual(names(r.matched), ['POS SHELL NAKAWA', 'SALARY NOV'])
  assert.deepEqual(names(r.missing), ['UMEME YAKA'])
  assert.deepEqual(r.months, [{ month: '2026-11', recorded: 100_000, missed: 60_000 }])
})

test('one entry matches one line, the closest', () => {
  const r = run([row('2026-11-02', 'Boda A', 5_000), row('2026-11-04', 'Boda B', 5_000)], { expenses: [exp('2026-11-04', 'Trip', 5_000)] })
  assert.deepEqual(names(r.matched), ['Boda B'])
  assert.deepEqual(names(r.missing), ['Boda A'])
})

test('unsure matches are set apart and can be rejected', () => {
  const rows = [row('2026-11-06', 'JANE N', 50_000), row('2026-11-10', 'CARREFOUR OASIS', 84_700)]
  const entries = recordedEntries({ expenses: [exp('2026-11-02', 'Lunch', 50_000), exp('2026-11-10', 'Carrefour', 85_000)] })
  const r = compareStatement(rows, entries)
  assert.equal(r.check.length, 2)
  const again = compareStatement(rows, entries, { rejected: new Set([`${rows[0].id}|${entries[0].id}`]) })
  assert.deepEqual(names(again.missing), ['JANE N'])
})

test('a scanned receipt’s items count together, and a reference settles it', () => {
  const r = run(
    [row('2026-11-06', 'POS QUALITY', 90_000), row('2026-11-20', 'TRF 0772', 40_000, 'out', 'FT2611ABC')],
    {
      expenses: [
        exp('2026-11-06', 'Milk', 30_000, { receipt_path: 'a' }), exp('2026-11-06', 'Rice', 60_000, { receipt_path: 'a' }),
        exp('2026-11-12', 'Mum · Ref FT2611ABC', 41_000),
      ],
    },
  )
  assert.equal(r.matched.length, 2)
})

test('charges are added up by month, never matched to unrelated small spending', () => {
  const rows = [row('2026-11-02', 'LEDGER FEE', 2_000), row('2026-11-09', 'EXCISE DUTY', 300)]
  const r = run(rows, { expenses: [exp('2026-11-02', 'Boda', 2_000)] })
  assert.deepEqual(r.missing.map((m) => [m.description, m.amount, m.count]), [['Bank charges', 2_300, 2]])
  const saved = run(rows, { expenses: [exp('2026-11-09', 'Bank charges', 2_300)] })
  assert.equal(saved.missing.length, 0)
})

test('cash, own transfers and reversals are not spending', () => {
  const r = run(
    [
      row('2026-11-02', 'ATM WITHDRAWAL GARDEN CITY', 200_000),
      row('2026-11-03', 'WALLET TO BANK', 50_000, 'in'),
      row('2026-11-04', 'POS JUMIA', 70_000), row('2026-11-06', 'REVERSAL POS JUMIA', 70_000, 'in'),
    ],
    {},
  )
  assert.equal(r.missing.length, 0)
  assert.equal(r.aside.length, 4)
  assert.deepEqual(r.months, [])
})

test('money put in a savings goal counts as recorded, once', () => {
  const r = run([row('2026-11-01', 'TRANSFER TO SAVINGS', 300_000), row('2026-11-09', 'TRANSFER TO SAVINGS', 80_000)], {
    contributions: [
      { id: 1, date: '2026-11-01', amount: 300_000, savings_goals: { name: 'School fees' } },
      { id: 2, date: '2026-11-09', amount: 80_000, expense_id: 'e1' },
    ],
  })
  assert.deepEqual(r.matched.map((m) => m.entry.label), ['School fees'])
})

test('investments count as recorded; card entries the bank never saw are listed', () => {
  const r = run([row('2026-11-01', 'SANLAM UNIT TRUST', 300_000), row('2026-11-30', 'SHOP', 1_000)], {
    investments: [{ id: 1, date: '2026-11-01', asset: 'Sanlam', tx_type: 'deposit', amount: 300_000 }],
    expenses: [exp('2026-11-10', 'Dinner', 95_000), exp('2026-11-11', 'Rolex', 6_000, { payment_method: 'Cash' }), exp('2026-11-29', 'Late', 9_000)],
  })
  assert.equal(r.matched[0].entry.type, 'investment')
  assert.deepEqual(r.extra.map((e) => e.label), ['Dinner'])
})
