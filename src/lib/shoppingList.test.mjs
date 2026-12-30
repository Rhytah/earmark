import test from 'node:test'
import assert from 'node:assert/strict'
import { trackBudgetItems } from './budgetItems.js'
import { couldRepeat, purchaseText, shoppingList, usualCost } from './shoppingList.js'

const item = (name, qty, unit, price = 0, extra = {}) => ({ id: name, name, qty, unit, lasts: 1, lasts_unit: 'month', price, ...extra })
const line = (...items) => [{ category: 'Groceries', type: 'variable', items }]
const exp = (id, date, description, amount) => ({ id, date, description, amount, category: 'Groceries' })
const today = '2026-12-30'
const names = (rows) => rows.map((r) => r.item.name)

test('lists what ran out or soon will, with what it should cost', () => {
  const budget = line(item('Sugar', 3, 'kg', 15000), item('Rice', 5, 'kg', 20000), item('Eggs', 1, 'tray', 14000), item('Tea', 1, 'packet', 4000))
  const rows = trackBudgetItems(budget, [
    exp('a', '2026-11-20', 'Sugar 3 kg', 15000), exp('b', '2026-12-02', 'Rice 5 kg', 20000), exp('c', '2026-12-25', 'Eggs 1 tray', 14000),
  ], today)
  const list = shoppingList(rows, today)
  assert.deepEqual(names(list.toBuy), ['Sugar', 'Rice'])
  assert.deepEqual([list.bought.length, list.cost], [0, 35000])
})

test('saving a purchase takes the item off the list, whatever its name or amount', () => {
  const items = [
    item('Sugar', 3, 'kg', 15000), item('Omo 500', 2, 'packet', 9000), item('Coke 500 ml', 6, 'bottle', 12000),
    item('Salt and pepper', 1, 'packet', 3000), item('Milk', 10, 'l', 20000), item('Fresh milk', 4, 'l', 9000),
  ]
  for (const it of items) {
    for (const qty of [it.qty, 1, 0.5]) {
      const old = exp('old', '2026-10-01', purchaseText(it, it.qty, it.unit), it.price)
      const bought = exp('new', today, purchaseText(it, qty, it.unit), it.price)
      const list = shoppingList(trackBudgetItems(line(...items), [old, bought], today), today)
      assert.deepEqual(names(list.toBuy), [], it.name)
      assert.deepEqual(names(list.bought), [it.name])
      assert.equal(list.bought[0].last.qty, qty, it.name)
      assert.equal(list.bought[0].last.estimated, false)
    }
  }
})

test('without a quantity it still counts as bought', () => {
  assert.equal(purchaseText(item('Sugar', 3, 'kg'), '', 'kg'), 'Sugar')
})

test('bought today and finished again goes back on the list', () => {
  const eggs = item('Eggs', 1, 'tray', 14000, { counts: [{ date: today, left: 0, bought: 1 }] })
  const list = shoppingList(trackBudgetItems(line(eggs), [exp('a', today, 'Eggs 1 tray', 14000)], today), today)
  assert.deepEqual([names(list.toBuy), list.bought.length], [['Eggs'], 0])
})

test('without a planned price, uses what you last paid for it alone', () => {
  const row = (...expenses) => trackBudgetItems(line(item('Sugar', 3, 'kg'), item('Rice', 5, 'kg')), expenses, today).find((r) => r.item.name === 'Sugar')
  assert.equal(usualCost(row(exp('a', '2026-10-01', 'Sugar 2 kg · Carrefour', 11000))), 16500)
  assert.equal(usualCost(row(exp('a', '2026-10-01', 'Sugar 3 kg', 14000), exp('b', '2026-11-01', 'Sugar 3 kg, rice 5 kg', 40000))), 14000)
  assert.equal(usualCost(row()), 0)
})

test('another item at the same price isn’t the same purchase', () => {
  const items = line(item('Sugar', 3, 'kg'), item('Rice', 5, 'kg'))[0].items.map((i) => ({ ...i, aka: '', ignored: [], counts: [] }))
  const entries = [{ about: 'Rice 5 kg' }, { about: 'Carrefour' }, { about: 'Sugar 3 kg' }]
  assert.deepEqual(couldRepeat(entries, items, items[0]).map((e) => e.about), ['Carrefour', 'Sugar 3 kg'])
})
