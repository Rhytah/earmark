import { daysBetween, formatQty, periodCover, plural, quantityText } from './budgetItems'
import { MONTH_SHORT, periodRange } from './budgetPeriods'

/** '2026-12-21' → '21 Dec'. */
export function shortDate(date) {
  const [, m, d] = String(date).split('-').map(Number)
  return `${d} ${MONTH_SHORT[m - 1]}`
}

/** A date ahead, with its year once "30 Jan" could be taken for the wrong one. */
export function untilDate(date, today) {
  return daysBetween(today, date) > 180 ? `${shortDate(date)} ${date.slice(0, 4)}` : shortDate(date)
}

/** A date behind, with its year when that isn't this year. */
export function pastDate(date, today) {
  const year = String(date).slice(0, 4)
  return year === String(today).slice(0, 4) ? shortDate(date) : `${shortDate(date)} ${year}`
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
  return `${item.name} ${quantityText(item.qty, item.unit)}`
}

/** Link that opens the expense form filled in for a refill. */
export function refillLink(item, category) {
  const params = new URLSearchParams({ add: '1', for: category, what: refillText(item) })
  if (item.price) params.set('amount', String(item.price))
  return `/expenses?${params}`
}

/** A period this close to starting is the one you're planning for. */
const PLAN_AHEAD_DAYS = 7

/** The period being planned: the one on screen, or the next one once the current one is nearly over. */
export function planningRange(view, anchor, today) {
  const shown = periodRange(view, anchor)
  if (shown.start > today) return shown
  const current = periodRange(view, today)
  const ahead = view === 'week' ? 2 : PLAN_AHEAD_DAYS
  return daysBetween(today, current.end) < ahead ? periodRange(view, current.next) : current
}

const ago = (date, today) => {
  const n = daysBetween(date, today)
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${plural(n, 'day')} ago`
}

/**
 * "You bought 1 tray 2 days ago. It should last until about 12 Jan. For January 2027, buying
 * 1 more tray would take you to about 27 Jan." As { bought, plan }, or null when there's nothing left over.
 */
export function coverText(row, range, today) {
  const cover = periodCover(row, range, today)
  if (!cover) return null
  const { item, last, left } = row
  const counted = item.counts.some((c) => last && c.date >= last.date)
  const bought = last && !counted
    ? `You bought ${last.estimated ? 'about ' : ''}${formatQty(last.qty, item.unit)} ${ago(last.date, today)}.`
    : `You have about ${formatQty(left, item.unit)} left.`
  const more = cover.more && formatQty(cover.more, item.unit)
  const plan = !more
    ? `That covers ${cover.covered ? '' : 'nearly all of '}${range.label}.`
    : cover.until > range.end
      ? `Buying ${more} more would cover all of ${range.label}.`
      : `For ${range.label}, buying ${more} more would take you to about ${untilDate(cover.until, today)}.`
  return { bought, lasts: `It should last until about ${untilDate(cover.runsOut, today)}.`, plan }
}
