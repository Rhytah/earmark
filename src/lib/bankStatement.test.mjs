import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mergeStatements, parseStatementLines, parseStatementMatrix, readDate, readMoney } from './bankStatement.js'
import { parseCsvText } from './csvExpenses.js'

const csv = (text) => parseStatementMatrix(parseCsvText(text))
const brief = (s) => s.rows.map((r) => [r.date, r.direction, r.amount])

/** "02/11/2026@40 Shell@110 45,000.00@>400" → words with positions; ">" means right-aligned at x. */
const line = (...cells) =>
  cells.flatMap(([text, at, right]) => {
    let x = right ? at - text.length * 5 : at
    return text.split(' ').map((w) => {
      const t = { text: w, x0: x, x1: x + w.length * 5 }
      x += (w.length + 1) * 5
      return t
    })
  })
const HEAD = line(['Date', 40], ['Narration', 110], ['Debit', 330, true], ['Credit', 420, true], ['Balance', 510, true])

test('reads the dates and amounts banks print', () => {
  assert.equal(readDate('02/11/2026').date, '2026-11-02')
  assert.equal(readDate('02-NOV-26 POS').date, '2026-11-02')
  assert.equal(readDate('Nov 2, 2026').date, '2026-11-02')
  assert.equal(readDate('11/25/2026', { monthFirst: true }).date, '2026-11-25')
  assert.equal(readDate('30 Dec', { end: '2027-01-15' }).date, '2026-12-30')
  assert.equal(readDate('31/02/2026'), null)
  assert.equal(readDate('02 Nov 50,000.00', { end: '2026-11-30' }).date, '2026-11-02')
  assert.deepEqual(readMoney('(1,250,000.00)'), { value: 1_250_000, neg: true, mark: null })
  assert.deepEqual(readMoney('45,000CR'), { value: 45_000, neg: false, mark: 'CR' })
  assert.equal(readMoney('FT26305ABC'), null)
})

test('CSV with debit and credit columns below a preamble', () => {
  const s = csv(`Account Statement,,,,
Currency,UGX,,,
Date,Value Date,Narration,Debit,Credit,Balance
01/11/2026,,Opening Balance,,,"1,000,000.00"
02/11/2026,02/11/2026,POS PURCHASE SHELL NAKAWA,"100,000.00",,"900,000.00"
28/11/2026,28/11/2026,SALARY NOV,,"3,000,000.00","3,900,000.00"
Total,,,"100,000.00","3,000,000.00",`)
  assert.deepEqual(brief(s), [['2026-11-02', 'out', 100_000], ['2026-11-28', 'in', 3_000_000]])
  assert.equal(s.gaps, 0)
  assert.equal(s.currency, 'UGX')
})

test('one amount column: the balance says which way, newest first too', () => {
  const s = csv(`Date,Details,Amount,Balance
2026-11-05,Umeme,60000,1240000
2026-11-04,Jane,300000,1300000
2026-11-03,Boda,8000,1000000`)
  assert.deepEqual(brief(s).slice(0, 2), [['2026-11-05', 'out', 60_000], ['2026-11-04', 'in', 300_000]])
})

test('signed amounts, Dr/Cr columns, and failed mobile money lines', () => {
  assert.deepEqual(brief(csv('Date,Description,Amount\n2026-11-05,Umeme,-60000\n2026-11-06,Jane,5000')), [
    ['2026-11-05', 'out', 60_000], ['2026-11-06', 'in', 5_000],
  ])
  assert.deepEqual(brief(csv('Date,Description,Dr/Cr,Amount\n2026-11-05,Umeme,Cr,60000')), [['2026-11-05', 'in', 60_000]])
  assert.deepEqual(brief(csv('Date,Status,To,Amount,Fee\n2026-11-05,Successful,Jane,-50000,1000\n2026-11-05,Failed,Jane,-50000,0')), [
    ['2026-11-05', 'out', 51_000],
  ])
})

test('flags a running balance that does not add up, and foreign currency', () => {
  const s = csv('Currency: USD\nDate,Details,Debit,Credit,Balance\n02/11/2026,A,100,,900\n03/11/2026,B,100,,700')
  assert.equal(s.gaps, 1)
  assert.equal(s.currency, 'USD')
  assert.equal(csv('hello,world').noTable, true)
})

test('PDF lines: columns, wrapped descriptions, value dates and page footers', () => {
  const s = parseStatementLines([
    line(['Statement period 01/11/2026 to 30/11/2026', 40]),
    HEAD,
    line(['01/11/2026', 40], ['Balance B/F', 110], ['1,000,000.00', 510, true]),
    line(['02/11/2026', 40], ['02/11/2026 POS PURCHASE', 110], ['45,000.00', 330, true], ['955,000.00', 510, true]),
    line(['CARREFOUR OASIS MALL', 110]),
    line(['Page 1 of 2', 250]),
    HEAD,
    line(['03/11/2026', 40], ['TRF FROM JANE', 110], ['0.00', 330, true], ['200,000.00', 420, true], ['1,155,000.00', 510, true]),
    line(['04/11/2026', 40], ['LEDGER FEE', 110], ['500', 330, true], ['1,154,500', 510, true]),
    line(['Closing Balance', 110], ['1,154,500.00', 510, true]),
  ])
  assert.deepEqual(brief(s), [['2026-11-02', 'out', 45_000], ['2026-11-03', 'in', 200_000], ['2026-11-04', 'out', 500]])
  assert.equal(s.rows[0].description, 'POS PURCHASE CARREFOUR OASIS MALL')
  assert.equal(s.gaps, 0)
})

test('PDF lines with no balance column use the headings', () => {
  const s = parseStatementLines([
    line(['Date', 40], ['Details', 110], ['Debit', 330, true], ['Credit', 420, true]),
    line(['02 Nov 2026', 40], ['Shop', 110], ['45,000.00', 330, true]),
    line(['03 Nov 2026', 40], ['Jane', 110], ['20,000.00', 420, true]),
  ])
  assert.deepEqual(brief(s), [['2026-11-02', 'out', 45_000], ['2026-11-03', 'in', 20_000]])
})

test('overlapping statements count a line once, but two equal payments in one stay', () => {
  const row = { date: '2026-11-02', amount: 5_000, direction: 'out', balance: null, description: 'Boda', ref: '' }
  assert.equal(mergeStatements([{ rows: [row, row] }, { rows: [row] }]).length, 2)
})
