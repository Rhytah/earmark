/**
 * The shopping list: budget items that ran out or soon will, and what you've already bought today.
 * Pure. Rows come from trackBudgetItems; marking one purchased saves an ordinary expense.
 */
import { itemsInExpense, namesOneThing, quantityText } from './budgetItems'
import { refillsDue } from './planReminders'

/** The planned amount at its usual price, or at what you last paid when the plan has no price. 0 = unknown. */
export function usualCost({ item, refills }) {
  if (item.price) return item.price
  for (const r of [...refills].reverse()) {
    // One expense for several things says nothing about the price of this one.
    const p = r.purchases.find((x) => x.qty > 0 && x.amount > 0 && namesOneThing(x.description))
    if (p) return Math.round((p.amount / p.qty) * item.qty)
  }
  return 0
}

/** { toBuy, bought, cost }: `cost` adds up the usual costs that are known. */
export function shoppingList(rows, today) {
  // Bought today is off the list, even when it was only a little. Unless you've said it's finished again.
  const bought = rows.filter((r) => r.last?.date === today && !r.finished)
  const toBuy = refillsDue(rows).filter((r) => !bought.includes(r))
  return { toBuy, bought, cost: toBuy.reduce((s, r) => s + usualCost(r), 0) }
}

/** The description to save, so the expense refills this item: "Sugar 3 kg". */
export function purchaseText(item, qty, unit) {
  return Number(qty) > 0 ? `${item.name} ${quantityText(Number(qty), unit)}` : item.name
}

/** Entries that could be this same purchase: not ones that name another item, like rice at the price of sugar. */
export function couldRepeat(entries, items, item) {
  return entries.filter((e) => !itemsInExpense(items, { description: e.about }).some((f) => f.item.id !== item.id))
}
