/**
 * "Put your leftover to work": at the start of a month, what was left of the
 * last one can go to savings goals, investments, or be carried into this month.
 * Pure helpers — the card in components/LeftoverCard.jsx does the saving.
 */
import { CARRY_OVER_SOURCE } from './income'
import { monthBounds, previousMonth } from './monthReview'

/** Offer the step in the first days of a month only. */
export const LEFTOVER_OFFER_DAYS = 10
/** Below this it isn't worth a card. */
export const LEFTOVER_MIN = 1000

const monthName = (month) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleString(undefined, { month: 'long' })
}

/** Same sum as the Dashboard's "Left to spend": income basis − spent − put into investments. */
export function monthLeftover({ incomeBasis, expenses = [], investments = [] }) {
  const spent = expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0)
  const invested = investments
    .filter((t) => t.tx_type === 'buy' || t.tx_type === 'deposit')
    .reduce((s, t) => s + Math.abs(Number(t.amount) || 0), 0)
  return Math.round((Number(incomeBasis) || 0) - spent - invested)
}

/**
 * Whether to offer `fromMonth`'s leftover on `today`: on its own in the first days
 * of the next month, or any time someone opens that past month (`viewing`).
 */
export function shouldOfferLeftover({ fromMonth, today = new Date(), leftover, handled, viewing = false }) {
  if (handled || !(leftover >= LEFTOVER_MIN)) return false
  const current = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`
  if (fromMonth >= current) return false
  if (viewing) return true
  return fromMonth === previousMonth(current) && today.getDate() <= LEFTOVER_OFFER_DAYS
}

/** Sum the split and say what's wrong with it, if anything. */
export function checkSplit(total, amounts) {
  const parts = Object.values(amounts || {}).map((v) => Math.max(0, Math.round(Number(v) || 0)))
  const assigned = parts.reduce((s, n) => s + n, 0)
  const cap = Math.max(0, Math.round(Number(total) || 0))
  let error = ''
  if (!cap) error = 'Enter how much was left over'
  else if (!assigned) error = 'Put an amount next to at least one place'
  else if (assigned > cap) error = `That's UGX ${(assigned - cap).toLocaleString()} more than was left over`
  return { assigned, rest: Math.max(0, cap - assigned), ok: !error, error }
}

/**
 * The rows to save. Goal and investment money is dated the last day of the month it
 * was left in, so it counts against that month — not against this month's spending.
 * The carry-over is income on the 1st of `intoMonth` (the current month).
 */
export function leftoverRecords({ fromMonth, intoMonth, amounts, goals = [], spaceId = null, investmentName = 'Savings' }) {
  const prev = fromMonth
  const lastDay = monthBounds(prev).end
  const note = `Left over from ${monthName(prev)}`
  const n = (k) => Math.max(0, Math.round(Number(amounts?.[k]) || 0))
  const out = { contributions: [], investment: null, carry: null }
  for (const g of goals) {
    const amount = n(`goal:${g.id}`)
    if (amount) out.contributions.push({ goal: g, amount, date: lastDay, note })
  }
  if (!spaceId && n('invest')) {
    out.investment = { date: lastDay, asset: investmentName, tx_type: 'deposit', amount: n('invest'), notes: note, ref: `leftover-${prev}` }
  }
  if (n('carry')) {
    out.carry = {
      date: `${intoMonth}-01`,
      source: CARRY_OVER_SOURCE,
      description: note,
      amount: n('carry'),
      payment_method: 'Bank transfer',
      shared_profile_id: spaceId ?? null,
    }
  }
  return out
}
