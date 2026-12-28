import { UNITS, plural } from './budgetItems'
import { MONTH_SHORT } from './budgetPeriods'

/** '2026-12-21' → '21 Dec'. */
export function shortDate(date) {
  const [, m, d] = String(date).split('-').map(Number)
  return `${d} ${MONTH_SHORT[m - 1]}`
}

/** Where an item stands, in a few words. */
export function stateLabel({ state, daysLeft, finished }) {
  if (state === 'new') return 'Not bought yet'
  if (state === 'out') {
    if (finished) return 'Finished'
    return daysLeft < 0 ? `Refill was due ${plural(-daysLeft, 'day')} ago` : 'Refill due today'
  }
  return `${plural(daysLeft, 'day')} left`
}

/** What to write on an expense so it refills the item as planned: "Sugar 3 kg". */
export function refillText(item) {
  const unit = UNITS.find((u) => u.id === item.unit) || UNITS[0]
  return `${item.name} ${item.qty} ${item.qty === 1 ? unit.one : unit.many}`
}

/** Link that opens the expense form filled in for a refill. */
export function refillLink(item, category) {
  const params = new URLSearchParams({ add: '1', for: category, what: refillText(item) })
  if (item.price) params.set('amount', String(item.price))
  return `/expenses?${params}`
}
