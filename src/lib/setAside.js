/**
 * Money set aside (emergency fund, policies, unit trusts, savings goals) is still yours,
 * so it is never spending. It leaves "Left to spend" once, counts in its own budget line,
 * and comes back to "Left to spend" when you take it out.
 *
 * It lives in two places: investment entries (the emergency fund included) and savings
 * goal contributions. Older records logged as expenses in a savings line keep counting
 * once, through the expense. Pure helpers: components/SetAsideSheet.jsx does the saving.
 */
import { monthBounds } from './monthReview'
import { txFlows } from './investmentsView'

/** Marks an investment entry as emergency fund money, whatever the budget line is called. */
export const EMERGENCY_SOURCE = 'emergency_fund'
/** Where goal money counts when no savings line fits it. */
export const GOALS_LINE = 'Savings goals'

const clean = (s) => String(s || '').trim().toLowerCase()
const amountOf = (r) => Number(r.amount) || 0
const sum = (rows, of = amountOf) => rows.reduce((s, r) => s + of(r), 0)

export function isEmergencyTx(tx, settings) {
  if (tx.source === EMERGENCY_SOURCE) return true
  const asset = clean(tx.asset)
  return asset !== '' && (asset === clean(settings?.emergency_category) || asset === 'emergency fund')
}

/** Whether an expense in this category is really money set aside. */
export function isSavingsCategory(category, settings) {
  if (!category) return false
  if (category === settings?.emergency_category || category === settings?.investments_category) return true
  return (settings?.budget || []).some((b) => b.category === category && b.type === 'savings')
}

/** Your own savings lines, without the emergency fund and investments ones. */
function otherSavingsLines(settings) {
  return (settings?.budget || [])
    .filter((b) => b.type === 'savings' && b.category !== settings.emergency_category && b.category !== settings.investments_category)
    .map((b) => b.category)
}

/** A savings line named after this goal, fund or policy, or null. */
function lineNamedAfter(name, lines) {
  const n = clean(name)
  if (!n) return null
  const exact = lines.find((l) => clean(l) === n)
  if (exact) return exact
  const words = ` ${n} `
  return lines.find((l) => clean(l).length > 3 && (words.includes(` ${clean(l)} `) || ` ${clean(l)} `.includes(words))) ?? null
}

/** The budget line a goal's money counts in. */
export function lineForGoal(goal, settings) {
  const lines = otherSavingsLines(settings)
  const named = lineNamedAfter(goal?.name, lines)
  if (named) return named
  if (clean(goal?.name).includes('emergency') && settings?.emergency_category) return settings.emergency_category
  return lines.find((l) => /^(savings?|savings? goals?|goals?)$/i.test(l.trim())) ?? (lines.length === 1 ? lines[0] : GOALS_LINE)
}

/** The budget line an investment entry counts in. */
export function lineForInvestment(tx, settings) {
  if (isEmergencyTx(tx, settings)) return settings.emergency_category
  return lineNamedAfter(tx.asset, otherSavingsLines(settings)) ?? settings.investments_category
}

/**
 * Every time money went into or out of savings, newest first:
 * { id, kind: 'emergency' | 'investment' | 'goal', name, line, date, net, note, record }.
 * `net` is + when set aside, − when taken out. Interest and fees never touch your pocket.
 * Contributions that also logged an expense are left out: the expense already counts.
 */
export function setAsideMoves({ transactions = [], goals = [], settings, start = null, end = null }) {
  const within = (date) => (!start || String(date) >= start) && (!end || String(date) <= end)
  const moves = []
  for (const t of transactions) {
    if (!within(t.date)) continue
    const flows = txFlows(t)
    const net = flows.putIn - flows.takenOut
    if (!net) continue
    const emergency = isEmergencyTx(t, settings)
    moves.push({
      id: `tx:${t.id}`,
      kind: emergency ? 'emergency' : 'investment',
      name: emergency ? settings.emergency_category : t.asset,
      line: lineForInvestment(t, settings),
      date: String(t.date),
      net,
      note: t.notes === 'Manual entry' ? '' : t.notes || '',
      record: t,
    })
  }
  for (const g of goals) {
    for (const c of g.savings_contributions || []) {
      if (c.expense_id || !within(c.date) || !amountOf(c)) continue
      moves.push({ id: `goal:${c.id}`, kind: 'goal', name: g.name, line: lineForGoal(g, settings), date: String(c.date), net: amountOf(c), note: c.note || '', record: c })
    }
  }
  return moves.sort((a, b) => b.date.localeCompare(a.date))
}

export function movesInMonth(moves, month) {
  const { start, end } = monthBounds(month)
  return moves.filter((m) => m.date >= start && m.date <= end)
}

/** Net set aside per budget line. */
export function netByLine(moves) {
  const map = {}
  for (const m of moves) map[m.line] = (map[m.line] || 0) + m.net
  return map
}

/** Add money set aside to a category → spent map, so each savings line shows what went into it. */
export function withSetAside(spentByCategory, moves) {
  const out = { ...spentByCategory }
  for (const [line, net] of Object.entries(netByLine(moves))) {
    // Taking out more than went in this month empties the line; it doesn't go below zero.
    const total = Math.max(0, (out[line] || 0) + net)
    if (total || line in out) out[line] = total
  }
  return out
}

/**
 * How expenses and savings moves share out the money:
 * spent (everyday spending), setAside (net, older savings expenses included),
 * used (both: what has left "Left to spend"), and the everyday expenses themselves.
 */
export function splitMoney({ expenses = [], moves = [], settings }) {
  const spending = expenses.filter((e) => !isSavingsCategory(e.category, settings))
  const spent = sum(spending)
  const setAside = sum(expenses) - spent + sum(moves, (m) => m.net)
  return { spending, spent, setAside, used: spent + setAside }
}

/** What's in the emergency fund: the last balance you entered, plus what moved since then. */
export function emergencyBalance({ snapshot = null, transactions = [], settings }) {
  const since = snapshot?.updated_at ? Date.parse(snapshot.updated_at) : null
  const moved = sum(
    transactions.filter((t) => isEmergencyTx(t, settings) && (since == null || !(Date.parse(t.created_at) <= since))),
    (t) => {
      const f = txFlows(t)
      return f.putIn + f.earned - f.takenOut - f.fees
    },
  )
  return Math.max(0, (Number(snapshot?.emergency_balance) || 0) + moved)
}

const dayGap = (a, b) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000

/**
 * Something already recorded that looks like this same money: same amount and direction,
 * within 5 days, or any time in the same month for the same `place` (goal, fund, policy)
 * and for savings logged as an expense. Returns { what: 'expense' | 'saving', name, date } or null.
 */
export function findSameMoney({ amount, date, place = '', out = false, expenses = [], moves = [], settings, looksSaved = () => false }) {
  const n = Number(amount) || 0
  if (!n || !date) return null
  const near = (d) => dayGap(String(d), date) <= 5
  const sameMonth = (d) => String(d).slice(0, 7) === date.slice(0, 7)
  const move = moves.find(
    (m) => (near(m.date) || (sameMonth(m.date) && clean(m.name) === clean(place))) && Math.abs(m.net - (out ? -n : n)) < 1,
  )
  if (move) return { what: 'saving', name: move.name, date: move.date }
  if (out) return null
  const e = expenses.find(
    (x) => (near(x.date) || sameMonth(x.date)) && Math.abs(amountOf(x) - n) < 1 && (isSavingsCategory(x.category, settings) || looksSaved(x)),
  )
  return e ? { what: 'expense', name: e.description || e.category, date: String(e.date) } : null
}
