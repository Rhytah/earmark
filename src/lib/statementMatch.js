/**
 * Compare a bank statement with what's in Earmark: which lines are recorded, which were
 * missed, and which card or bank entries never reached the bank. Pure.
 */
import { isCarryOver } from './income'
import { looksLikeOwnTransfer } from './entryRouter'
import { applyOwnAccountRule } from './smsAutomation'
import { nameFromNarration, titleCase } from './smsTransactions'

const DAY = 86_400_000
export const dayGap = (a, b) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY
const monthOf = (date) => date.slice(0, 7)

/** Card payments can take a few days to reach the statement. */
const MAX_DAYS = 5

const CHARGE = /\b(?:charges?|fees?|excise|levy|duty|commission|tariff|maintenance|sms alerts?|withholding tax|w\/?tax)\b/i
const NOT_CHARGE = /\b(?:school|tuition|college|university|academy|ura|gym|exam)\b/i
const MAX_CHARGE = 50_000
const CASH = /\b(?:atm|cash\s*(?:withdrawal|w\/?d(?:l|raw)?|out)|withdrawal by|self withdrawal|cwd)\b/i
const REVERSAL = /\b(?:revers(?:al|ed)|rvsl|refund)\b/i
const CARD = /\b(?:pos|card|visa|mastercard|purchase)\b/i

const STOP = new Set(['the', 'and', 'for', 'from', 'pos', 'purchase', 'payment', 'card', 'visa', 'transfer', 'trf', 'ref', 'uganda', 'kampala', 'ltd', 'limited', 'bank', 'debit', 'credit', 'online'])
export const wordsOf = (text) => new Set(String(text || '').toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2 && !STOP.has(w)))
const sharedWords = (a, b) => [...a].filter((w) => b.has(w)).length

const isCharge = (r) => r.direction === 'out' && r.amount <= MAX_CHARGE && CHARGE.test(r.description) && !NOT_CHARGE.test(r.description)

/** Everything recorded, in one shape. Items from one scanned receipt count as one payment. */
export function recordedEntries({ expenses = [], income = [], investments = [], contributions = [] }) {
  const out = []
  const receipts = new Map()
  for (const e of expenses) {
    const entry = {
      id: `e-${e.id}`,
      type: 'expense',
      direction: 'out',
      date: e.date,
      amount: Number(e.amount) || 0,
      label: e.description || e.category,
      text: `${e.description || ''} ${e.category || ''}`,
      about: e.description || '',
      category: e.category,
      method: e.payment_method || '',
      other: Boolean(e.other),
    }
    const group = e.receipt_path && receipts.get(e.receipt_path)
    if (group) {
      group.amount += entry.amount
      group.text += ` ${entry.text}`
      group.about += ` ${entry.about}`
      group.items += 1
      group.label = `Receipt, ${group.items} items`
      continue
    }
    if (e.receipt_path) receipts.set(e.receipt_path, Object.assign(entry, { items: 1 }))
    out.push(entry)
  }
  for (const r of income) {
    if (isCarryOver(r)) continue
    const label = r.description || r.source
    out.push({ id: `i-${r.id}`, type: 'income', direction: 'in', date: r.date, amount: Number(r.amount) || 0, label, text: `${label} ${r.source || ''}`, method: r.payment_method || '' })
  }
  for (const t of investments) {
    const paidIn = t.tx_type === 'deposit' || t.tx_type === 'buy'
    if (!paidIn && t.tx_type !== 'withdrawal' && t.tx_type !== 'sell') continue
    out.push({ id: `v-${t.id}`, type: 'investment', direction: paidIn ? 'out' : 'in', date: t.date, amount: Math.abs(Number(t.amount) || 0), label: t.asset, text: `${t.asset || ''} ${t.notes || ''} ${t.trans_no || ''}`, method: '' })
  }
  for (const c of contributions) {
    // One that also logged an expense is already in the list as that expense.
    if (c.expense_id) continue
    const name = c.savings_goals?.name || 'Savings goal'
    out.push({ id: `s-${c.id}`, type: 'saving', direction: c.amount > 0 ? 'out' : 'in', date: c.date, amount: Math.abs(Number(c.amount) || 0), label: name, text: `${name} ${c.note || ''}`, method: '' })
  }
  return out.filter((e) => e.date && e.amount > 0).map((e) => ({ about: e.text, ...e }))
}

/** How well a statement line and an entry agree: { score, sure } or null. */
function compare(row, entry) {
  if (row.direction !== entry.direction) return null
  const gap = dayGap(row.date, entry.date)
  const diff = Math.abs(row.amount - entry.amount)
  const byRef = row.ref.length >= 5 && entry.text.replace(/[^A-Za-z0-9]/g, '').toUpperCase().includes(row.ref.toUpperCase())
  if (byRef && diff <= row.amount * 0.1) return { score: 200 - gap, sure: true }
  if (gap > MAX_DAYS) return null
  // Small charges share amounts with boda rides and snacks, so the words have to agree.
  if (row.charge && !CHARGE.test(entry.text)) return null
  const shared = sharedWords(row.words, entry.words)
  if (diff < 1) return { score: 100 - gap * 8 + Math.min(shared, 3) * 15, sure: gap <= 1 || shared > 0 }
  // Rounded by hand, or a fee left out.
  if (shared && gap <= 3 && diff <= Math.max(1_000, row.amount * 0.03)) return { score: 30 - gap * 4 + shared * 5, sure: false }
  return null
}

function pairUp(rows, entries, rejected) {
  const pairs = []
  for (const row of rows) {
    for (const entry of entries) {
      if (rejected.has(`${row.id}|${entry.id}`)) continue
      const c = compare(row, entry)
      if (c) pairs.push({ row, entry, ...c })
    }
  }
  pairs.sort((a, b) => b.score - a.score)
  const rowDone = new Map()
  const entryDone = new Set()
  for (const p of pairs) {
    if (rowDone.has(p.row.id) || entryDone.has(p.entry.id)) continue
    rowDone.set(p.row.id, p)
    entryDone.add(p.entry.id)
  }
  return { rowDone, entryDone }
}

/** What's left of the charges becomes one line a month, so they don't bury everything else. */
function groupCharges(rows) {
  const byMonth = new Map()
  const rest = []
  for (const r of rows) {
    if (!r.charge) rest.push(r)
    else byMonth.set(monthOf(r.date), [...(byMonth.get(monthOf(r.date)) || []), r])
  }
  for (const [month, list] of byMonth) {
    if (list.length === 1) rest.push(list[0])
    else {
      rest.push({
        id: `charges-${month}`,
        date: list.at(-1).date,
        description: 'Bank charges',
        ref: '',
        amount: Math.round(list.reduce((s, r) => s + r.amount, 0) * 100) / 100,
        direction: 'out',
        charge: true,
        count: list.length,
        words: wordsOf('Bank charges'),
      })
    }
  }
  return rest
}

/** Money sent and returned cancels out: mark both lines. */
function markReversals(rows) {
  const used = new Set()
  for (const back of rows) {
    if (back.direction !== 'in' || !REVERSAL.test(back.description)) continue
    const sent = rows.find((r) => r.direction === 'out' && !used.has(r.id) && Math.abs(r.amount - back.amount) < 1 && dayGap(r.date, back.date) <= 14)
    if (sent) used.add(sent.id).add(back.id)
  }
  return used
}

/** The statement line in the shape the message import uses, so both save the same way. */
export function statementTx(row, ownAccounts = []) {
  const text = row.description
  const cash = row.direction === 'out' && CASH.test(text)
  const name = row.charge ? 'Bank charges' : nameFromNarration(text.replace(row.ref || '\u0000', ' ').replace(/\b[\dX*]{6,}\b/gi, ' ').replace(/\s+/g, ' '))
  const tx = {
    kind: cash ? 'transfer' : row.direction === 'in' ? 'income' : 'expense',
    label: cash ? 'Cash withdrawal' : row.charge ? 'Bank charges' : CARD.test(text) ? 'Card payment' : row.direction === 'in' ? 'Money received' : 'Payment',
    amount: row.amount,
    fee: 0,
    date: row.date,
    dateGuessed: false,
    counterparty: name || titleCase(text.slice(0, 60)),
    reason: '',
    ref: row.ref,
    provider: 'Bank',
    raw: text,
  }
  if (looksLikeOwnTransfer(text)) return { ...tx, kind: 'transfer', label: 'Between your accounts', ownTransfer: true }
  return applyOwnAccountRule(tx, ownAccounts)
}

/**
 * @param {object[]} statementRows  from mergeStatements
 * @param {object[]} entries        from recordedEntries
 * @returns {{ matched, check, missing, aside, extra, months }}
 *   matched: recorded · check: probably recorded, amount or date is a little off ·
 *   missing: not recorded · aside: not spending or income (cash, own transfers, reversals) ·
 *   extra: card and bank entries the statement doesn't show · months: totals of money out
 */
export function compareStatement(statementRows, entries, { ownAccounts = [], rejected = new Set() } = {}) {
  const rows = statementRows.map((r) => ({ ...r, charge: isCharge(r), words: wordsOf(r.description) }))
  const recorded = entries.map((e) => ({ ...e, words: wordsOf(e.text) }))

  const reversed = markReversals(rows)
  const live = rows.filter((r) => !reversed.has(r.id))
  const first = pairUp(live, recorded, rejected)
  const left = groupCharges(live.filter((r) => !first.rowDone.has(r.id)))
  const second = pairUp(left.filter((r) => r.count), recorded.filter((e) => !first.entryDone.has(e.id)), rejected)

  const out = { matched: [], check: [], missing: [], aside: [] }
  for (const p of [...first.rowDone.values(), ...second.rowDone.values()]) {
    out[p.sure ? 'matched' : 'check'].push({ ...p.row, entry: p.entry })
  }
  for (const r of left) {
    if (second.rowDone.has(r.id)) continue
    const tx = statementTx(r, ownAccounts)
    out[tx.kind === 'transfer' ? 'aside' : 'missing'].push({ ...r, tx })
  }
  for (const r of rows) {
    if (reversed.has(r.id)) out.aside.push({ ...r, tx: { ...statementTx(r), kind: 'skip', label: 'Reversed' } })
  }

  const months = new Map()
  const add = (list, key) => {
    for (const r of list) {
      if (r.direction !== 'out') continue
      const m = months.get(monthOf(r.date)) || { month: monthOf(r.date), recorded: 0, missed: 0 }
      m[key] += r.amount
      months.set(m.month, m)
    }
  }
  add([...out.matched, ...out.check], 'recorded')
  add(out.missing, 'missed')

  const dates = rows.map((r) => r.date).sort()
  const used = new Set([...first.entryDone, ...second.entryDone])
  // The last days are left out: those payments may still be on their way to the statement.
  const extra = dates.length
    ? recorded.filter(
        (e) => e.type === 'expense' && !e.other && !used.has(e.id) && /card|bank|visa/i.test(e.method) && e.date >= dates[0] && e.date <= dates.at(-1) && dayGap(e.date, dates.at(-1)) >= 3,
      )
    : []

  const byDate = (a, b) => a.date.localeCompare(b.date)
  for (const list of Object.values(out)) list.sort(byDate)
  return { ...out, extra: extra.sort(byDate), months: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)) }
}
