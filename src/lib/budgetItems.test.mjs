import test from 'node:test'
import assert from 'node:assert/strict'
import {
  addDays, deleteItem, formatQty, itemsInExpense, joinQuantity, monthlyCost, normalizeItem, periodCover, previewRefills, readQuantity,
  saveItem, splitQuantity, trackBudgetItems, trackItem, withCount, withIgnored,
} from './budgetItems.js'
import { coverText, pastDate, planningRange, untilDate } from './budgetItemText.js'
import { itemKey } from './spendingInsights.js'
import { normalizeBudget } from './sharedBudget.js'
import { renameBudgetReferences, upsertLine } from './budgetEdits.js'

const sugar = normalizeItem({ id: 's', name: 'Sugar', qty: 3, unit: 'kg', lasts: 1, lasts_unit: 'month', price: 15000 })
const soap = normalizeItem({ id: 'b', name: 'Bar soap', aka: 'Mukwano, detergent', qty: 2, unit: 'bar', lasts: 2, lasts_unit: 'week' })
const eggs = normalizeItem({ id: 'e', name: 'Eggs', qty: 1, unit: 'tray', lasts: 10, lasts_unit: 'day' })
const buy = (date, qty, extra = {}) => ({ id: date, date, qty, amount: 15000, estimated: false, ...extra })
const exp = (id, date, description, amount = 15000, category = 'Groceries') => ({ id, date, description, amount, category })

test('reads quantities in the item’s own unit', () => {
  const cases = [
    ['Sugar 2kg', 2], ['2 kg sugar', 2], ['sugar 500g', 0.5], ['sugar 2 x 500g', 1], ['sugar 500g x 3', 1.5],
    ['sugar half kg', 0.5], ['half a kilo of sugar', 0.5], ['sugar 1/2 kg', 0.5], ['sugar 1.5kg', 1.5], ['sugar 1,5 kg', 1.5],
    ['sugar 2,000g', 2], ['sugar x3', 3], ['3x sugar', 3], ['sugar 3', 3], ['sugar', null], ['sugar 15000', null],
    ['sugar 2 packets', null], ['sugar B12', null],
  ]
  for (const [text, want] of cases) assert.equal(readQuantity(text, sugar, 15000), want, text)
  assert.equal(readQuantity('soap 2 x 800g', soap), 2)
  assert.equal(readQuantity('Omo 500', { ...soap, name: 'Omo 500', aka: '' }), null)
  assert.equal(readQuantity('Omo 500 2 bars', { ...soap, name: 'Omo 500', aka: '' }), 2)
})

test('finds items by whole words, plurals, other names, and several in one entry', () => {
  const items = [sugar, soap, eggs, normalizeItem({ id: 'r', name: 'Rice', qty: 5, unit: 'kg', lasts: 1 }), normalizeItem({ id: 'br', name: 'Basmati rice', qty: 5, unit: 'kg', lasts: 1 })]
  const ids = (d) => itemsInExpense(items, exp('x', '2026-12-01', d)).map((f) => [f.item.id, f.qty])
  assert.deepEqual(ids('Sugar 2kg · Carrefour'), [['s', 2]])
  assert.deepEqual(ids('Price check'), [])
  assert.deepEqual(ids('basmati rice 10kg'), [['br', 10]])
  assert.deepEqual(ids('egg 2 trays'), [['e', 2]])
  assert.deepEqual(ids('Mukwano 3 bars'), [['b', 3]])
  assert.deepEqual(ids('Sugar 2kg, rice 5kg and eggs'), [['s', 2], ['r', 5], ['e', 1]])
  assert.deepEqual(ids('Sugar 1kg · Sugar shop'), [['s', 1]])
})

test('without a quantity, the price says how much was bought', () => {
  const qty = (amount) => itemsInExpense([sugar], exp('x', '2026-12-01', 'Sugar', amount))[0]
  assert.deepEqual([qty(15000).qty, qty(15000).estimated], [3, true])
  assert.equal(qty(17000).qty, 3) // price went up a little
  assert.equal(qty(30000).qty, 6)
  assert.equal(qty(5000).qty, 1)
})

test('uses an item up evenly and says when it runs out', () => {
  const t = trackItem(sugar, [buy('2026-12-01', 3)], '2026-12-11')
  assert.equal(t.left, 2)
  assert.equal(t.pct, 67)
  assert.equal(t.runsOut, '2026-12-31')
  assert.equal(t.daysLeft, 20)
  assert.equal(t.state, 'ok')
  assert.equal(trackItem(sugar, [buy('2026-12-01', 3)], '2026-12-27').state, 'low')
  assert.equal(trackItem(sugar, [buy('2026-12-01', 3)], '2027-01-04').state, 'out')
  assert.equal(trackItem(sugar, [], '2026-12-11').state, 'new')
  // Purchases dated ahead don't count yet.
  assert.equal(trackItem(sugar, [buy('2026-12-20', 3)], '2026-12-11').state, 'new')
})

test('an early refill shows how early, and carries what was left', () => {
  const t = trackItem(sugar, [buy('2026-12-01', 3), buy('2026-12-21', 3)], '2026-12-21')
  assert.equal(t.last.early, 10)
  assert.equal(t.last.timing, 'early')
  assert.equal(t.last.leftover, 1)
  assert.equal(t.last.leftoverKnown, false)
  assert.equal(t.left, 4)
  assert.equal(t.pct, 100)
  assert.equal(t.runsOut, addDays('2026-12-21', 40))
})

test('saying it had run out before the refill drops the leftover', () => {
  const counted = withCount(sugar, { date: '2026-12-21', left: 0 })
  const t = trackItem(counted, [buy('2026-12-01', 3), buy('2026-12-21', 3)], '2026-12-21')
  assert.equal(t.last.early, 10)
  assert.equal(t.last.leftover, 0)
  assert.equal(t.last.leftoverKnown, true)
  assert.equal(t.left, 3)
  assert.equal(t.runsOut, '2027-01-20')
})

test('late and on-time refills', () => {
  assert.equal(trackItem(sugar, [buy('2026-11-01', 3), buy('2026-12-06', 3)], '2026-12-06').last.timing, 'late')
  assert.equal(trackItem(sugar, [buy('2026-11-01', 3), buy('2026-12-01', 3)], '2026-12-06').last.timing, 'on-time')
})

test('counts: finished early, and shopping logged after a count the same day', () => {
  const done = trackItem(withCount(sugar, { date: '2026-12-21', left: 0, bought: 0 }), [buy('2026-12-01', 3)], '2026-12-21')
  assert.equal(done.state, 'out')
  assert.deepEqual(done.finished, { date: '2026-12-21', early: 10 })

  // Counted 3.5 kg after buying 3; buying 1 more later that day makes 4.5.
  const item = withCount(sugar, { date: '2026-12-21', left: 3.5, bought: 3 })
  assert.equal(trackItem(item, [buy('2026-12-21', 3)], '2026-12-21').left, 3.5)
  assert.equal(trackItem(item, [buy('2026-12-21', 3), buy('2026-12-21', 1, { id: 'b' })], '2026-12-21').left, 4.5)
  // A starting count works before anything was bought.
  assert.equal(trackItem(withCount(sugar, { date: '2026-12-21', left: 1.5 }), [], '2026-12-21').daysLeft, 15)
})

test('learns the real pace from three refills', () => {
  const every20 = [buy('2026-10-01', 3), buy('2026-10-21', 3), buy('2026-11-10', 3)]
  assert.deepEqual(trackItem(sugar, every20, '2026-11-10').pace, { days: 20, faster: true })
  assert.equal(trackItem(sugar, every20.slice(0, 2), '2026-11-10').pace, null)
  const onPlan = [buy('2026-10-01', 3), buy('2026-10-31', 3), buy('2026-11-30', 3)]
  assert.equal(trackItem(sugar, onPlan, '2026-11-30').pace, null)
})

const budget = [
  { category: 'Groceries', amount: 400000, type: 'variable', items: [sugar, eggs] },
  { category: 'Dining', amount: 100000, type: 'variable' },
]

test('only expenses in the item’s line count, most urgent first', () => {
  const rows = trackBudgetItems(budget, [
    exp('1', '2026-12-01', 'Sugar 3kg'), exp('2', '2026-12-10', 'Sugar cane juice', 3000, 'Dining'), exp('3', '2026-12-01', 'Eggs'),
  ], '2026-12-12')
  assert.deepEqual(rows.map((r) => [r.item.id, r.state, r.refills.length]), [['e', 'out', 1], ['s', 'ok', 1]])
})

test('an expense marked “not this item” stops counting', () => {
  const lines = saveItem(budget, 'Groceries', withIgnored(sugar, '1')).budget
  assert.equal(trackBudgetItems(lines, [exp('1', '2026-12-01', 'Sugar 3kg')], '2026-12-12').find((r) => r.item.id === 's').state, 'new')
})

test('previews a refill while it is typed, and while editing it', () => {
  const saved = [exp('1', '2026-12-01', 'Sugar 3kg')]
  const draft = { date: '2026-12-16', description: 'Sugar 3kg', amount: 15000, category: 'Groceries' }
  const [p] = previewRefills(budget, saved, draft, '2026-12-16')
  assert.equal(p.qty, 3)
  assert.equal(p.refill.early, 15)
  assert.equal(p.refill.leftover, 1.5)
  const [edit] = previewRefills(budget, saved, { ...saved[0], description: 'Sugar 6kg' }, '2026-12-01')
  assert.equal(edit.left, 6)
  assert.deepEqual(previewRefills(budget, saved, { ...draft, category: 'Dining' }, '2026-12-16'), [])
})

test('saves, moves and deletes items; refuses bad ones', () => {
  const added = saveItem(budget, 'Dining', { name: ' Coffee ', qty: '250', unit: 'g', lasts: '2', lasts_unit: 'week' })
  assert.equal(added.budget[1].items[0].name, 'Coffee')
  const moved = saveItem(added.budget, 'Groceries', added.item)
  assert.equal(moved.budget[1].items.length, 0)
  assert.equal(moved.budget[0].items.length, 3)
  assert.equal(deleteItem(moved.budget, added.item.id)[0].items.length, 2)
  assert.match(saveItem(budget, 'Groceries', { name: 'sugar', qty: 1, lasts: 1 }).error, /already track/)
  assert.match(saveItem(budget, 'Groceries', { name: '', qty: 1, lasts: 1 }).error, /name/)
  assert.match(saveItem(budget, 'Groceries', { name: 'Tea', qty: 0, lasts: 1 }).error, /how much/)
})

test('items survive shared budgets, line edits and renames', () => {
  assert.equal(normalizeBudget(budget)[0].items.length, 2)
  assert.equal('items' in normalizeBudget(budget)[1], false)
  const edited = upsertLine(budget, 'Groceries', { category: 'Food', type: 'variable', period: 'month', period_amount: 1 })
  assert.equal(edited.budget[0].items.length, 2)
  assert.ok(renameBudgetReferences({ budget }, 'a', 'b'))
})

test('words and money', () => {
  assert.equal(formatQty(0.5, 'kg'), '500 g')
  assert.equal(formatQty(1, 'bar'), '1 bar')
  assert.equal(formatQty(2.25, 'l'), '2.3 litres')
  assert.equal(monthlyCost(sugar), 15208)
})

test('a pack size next to a count is not the quantity', () => {
  const coke = normalizeItem({ id: 'c', name: 'Coke', qty: 6, unit: 'bottle', lasts: 1, lasts_unit: 'month' })
  assert.equal(readQuantity('Coke 500ml 3 bottles', coke), 3)
})

test('writes a quantity into a description and takes it out again unchanged', () => {
  assert.equal(joinQuantity('Eggs', 1, 'tray'), 'Eggs 1 tray')
  assert.equal(joinQuantity('Eggs · Carrefour', '2', 'tray'), 'Eggs 2 trays · Carrefour')
  assert.equal(joinQuantity('Sugar 2kg', 3, 'kg'), 'Sugar 3 kg')
  assert.equal(joinQuantity('2 kg of sugar', 500, 'g'), 'sugar 500 g')
  assert.equal(joinQuantity('Coke 500ml', 3, 'bottle'), 'Coke 500ml 3 bottles')
  assert.equal(joinQuantity('Eggs', '', 'tray'), 'Eggs')
  assert.equal(joinQuantity('', 2, 'tray'), '')
  assert.deepEqual(splitQuantity('Eggs 2 trays · Carrefour'), { description: 'Eggs · Carrefour', qty: '2', unit: 'tray' })
  for (const text of ['Sugar 2kg', 'Eggs 1 trays', 'Rent', 'Coke 500ml', 'Flight 12 Jan', '2 kg']) {
    assert.deepEqual(splitQuantity(text), { description: text, qty: '', unit: '' }, text)
  }
  for (const text of ['Eggs 1 tray', 'Sugar 0.5 kg', 'Coke 500ml 3 bottles', 'Milk 2 litres · Shop']) {
    const p = splitQuantity(text)
    assert.ok(p.qty, text)
    assert.equal(joinQuantity(p.description, p.qty, p.unit), text)
  }
})

test('an entry with a quantity still groups with the same thing without one', () => {
  assert.equal(itemKey('Eggs 1 tray'), itemKey('Eggs'))
  assert.equal(itemKey('Soap 3 bars'), itemKey('Soap'))
})

test('says what a recent purchase covers in the period being planned', () => {
  const plan = (item, purchases, view, anchor, today) => {
    const row = trackItem(normalizeItem(item), purchases, today)
    return coverText(row, planningRange(view, anchor, today), today)
  }
  const monthly = { name: 'Eggs', qty: 2, unit: 'tray', lasts: 1, lasts_unit: 'month' }
  assert.deepEqual(plan(monthly, [buy('2026-12-28', 1)], 'month', '2026-12-30', '2026-12-30'), {
    bought: 'You bought 1 tray 2 days ago.',
    lasts: 'It should last until about 12 Jan.',
    plan: 'For January 2027, buying 1 tray more would take you to about 27 Jan.',
  })
  // Used up before the period starts, or never bought: nothing to say.
  assert.equal(plan(monthly, [buy('2026-12-01', 2)], 'month', '2026-12-30', '2026-12-30'), null)
  assert.equal(plan(monthly, [], 'month', '2026-12-30', '2026-12-30'), null)
  assert.equal(plan(monthly, [buy('2026-12-28', 1)], 'month', '2027-03-01', '2026-12-30'), null)
  // Olive oil, 0.2 of a litre left, planning a whole year: 2 litres reach into the next January.
  const oil = { name: 'Olive oil', qty: 1, unit: 'l', lasts: 6, lasts_unit: 'month', counts: [{ date: '2026-12-30', left: 0.2 }] }
  assert.deepEqual(plan(oil, [], 'year', '2026-12-30', '2026-12-30'), {
    bought: 'You have about 200 ml left.',
    lasts: 'It should last until about 4 Feb.',
    plan: 'Buying 2 litres more would cover all of 2027.',
  })
  assert.equal(periodCover(trackItem(normalizeItem(oil), [], '2026-12-30'), planningRange('year', '2026-12-30', '2026-12-30'), '2026-12-30').until, '2028-01-30')
  assert.equal(untilDate('2028-01-30', '2026-12-30'), '30 Jan 2028')
  assert.equal(untilDate('2027-01-27', '2026-12-30'), '27 Jan')
  // Enough for all of it.
  assert.equal(plan(monthly, [buy('2026-12-28', 4)], 'month', '2027-01-01', '2026-12-30').plan, 'That covers January 2027.')
})

test('plans for the period on screen, or the next one when this one is nearly over', () => {
  assert.equal(planningRange('month', '2026-12-10', '2026-12-10').start, '2026-12-01')
  assert.equal(planningRange('month', '2026-12-30', '2026-12-30').start, '2027-01-01')
  assert.equal(planningRange('month', '2027-02-01', '2026-12-10').start, '2027-02-01')
  assert.equal(planningRange('month', '2026-10-01', '2026-12-10').start, '2026-12-01')
})

test('refills from last year keep their year, and count days across New Year', () => {
  const today = '2027-01-01'
  const budget = [{ category: 'Transport', items: [{ id: 'f', name: 'Fuel', qty: 70, unit: 'l', lasts: 1, lasts_unit: 'month', price: 490000, counts: [{ date: today, left: 45 }] }] }]
  const buy = (id, date, description, amount) => ({ id, date, category: 'Transport', description, amount })
  const [row] = trackBudgetItems(budget, [
    buy('a', '2026-03-03', 'Fuel', 205978),
    buy('b', '2026-03-03', 'Fuel', 205978),
    buy('c', '2026-03-14', 'fuel', 50000),
    buy('d', '2026-12-27', '44.5 litres of fuel from Rubis Ntinda', 306605),
  ], today)
  assert.deepEqual(row.refills.map((r) => [pastDate(r.date, today), r.early]), [['3 Mar 2026', null], ['14 Mar 2026', 14], ['27 Dec 2026', -271]])
  assert.equal(row.daysLeft, 19)
  assert.equal(row.runsOut, '2027-01-20')
  // The same dates a year apart are not the same refill.
  const [old] = trackBudgetItems(budget, [buy('a', '2025-12-27', 'Fuel 70 litres', 0), buy('b', '2026-12-27', 'Fuel 70 litres', 0)], today)
  assert.equal(old.refills[1].early, -335)
  assert.equal(pastDate('2027-01-01', today), '1 Jan')
})

test('a long gap in the records is not a slow pace', () => {
  const fuel = { id: 'f', name: 'Fuel', qty: 70, unit: 'l', lasts: 1, lasts_unit: 'month' }
  const pace = (...bought) => {
    const expenses = bought.map(([date, qty], id) => ({ id, date, category: 'Transport', description: `Fuel ${qty} litres`, amount: 0 }))
    return trackBudgetItems([{ category: 'Transport', items: [fuel] }], expenses, '2027-03-31')[0].pace
  }
  const before = [['2026-03-03', 58], ['2026-03-14', 7]]
  assert.equal(pace(...before, ['2026-12-27', 44.5]), null)
  // Three refills after the gap are enough, and only they count.
  assert.deepEqual(pace(...before, ['2026-12-27', 70], ['2027-01-16', 70], ['2027-02-05', 70]), { days: 20, faster: true })
  // Going twice as slow as planned is a pace, not a gap.
  assert.deepEqual(pace(['2026-11-01', 70], ['2026-12-31', 70], ['2027-03-01', 70]), { days: 60, faster: false })
})
