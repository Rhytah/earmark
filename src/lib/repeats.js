/**
 * Spot money that's already in Earmark before it's added again: a receipt for something
 * typed in by hand, a message for a payment the statement check added, savings logged
 * as an expense. Only flags; you decide. Pure: lib/useRecordedEntries.js loads the entries.
 */
import { shortDate } from './budgetItemText'
import { fmt } from './constants'
import { dayGap, wordsOf } from './statementMatch'

/** Card payments can carry a later date than the purchase. */
const NEAR_DAYS = 3
const SAVINGS_DAYS = 5

const isSaving = (type) => type === 'investment' || type === 'saving'
/** 5,000 for a boda happens all the time; 84,700 or 150,000 twice is worth a question. */
const telling = (amount) => amount >= 20_000 || amount % 500 !== 0
const shares = (a, b) => [...a].some((w) => b.has(w))
const refOf = (text) => /\bRef\s+([A-Z0-9]{5,})/i.exec(text || '')?.[1]?.toUpperCase() ?? null

/** Days between the two when they look like the same money, else null. */
function sameMoney(item, entry) {
  if ((item.direction ?? 'out') !== entry.direction) return null
  const amount = item.amounts.find((a) => a > 0 && Math.abs(a - entry.amount) < 1)
  if (!amount) return null
  const gap = dayGap(item.date, entry.date)
  const [refA, refB] = [refOf(item.text), refOf(entry.text)]
  if (refA && refB) return refA === refB ? gap : null

  const sameName = shares(wordsOf(item.text), wordsOf(entry.about))
  if (isSaving(entry.type) || item.saved) {
    const close = gap <= SAVINGS_DAYS || item.date.slice(0, 7) === entry.date.slice(0, 7)
    if (close && (sameName || (item.saved && isSaving(entry.type)))) return gap
  }
  // A bill typed in as an expense on another day, then marked paid.
  if (item.within && gap <= item.within && sameName) return gap
  if (gap === 0) return telling(amount) || sameName || (item.category && item.category === entry.category) ? 0 : null
  return gap <= NEAR_DAYS && sameName && telling(amount) ? gap : null
}

/**
 * @param {object[]} items  about to be added: { id, date, amounts, text, category?, direction?, saved?, within? }.
 *   `within`: days either side that the same name and amount count. `amounts`: any of them counts as the same (with and without fees). `saved`: it's savings, not spending.
 * @param {object[]} entries  from recordedEntries
 * @returns {Map} item id → the entry it repeats. Each entry answers for one item, the closest in date.
 */
export function findRepeats(items, entries) {
  const pairs = []
  for (const item of items) {
    if (!item.date) continue
    for (const entry of entries) {
      const gap = sameMoney(item, entry)
      if (gap != null) pairs.push({ item, entry, gap })
    }
  }
  pairs.sort((a, b) => a.gap - b.gap)
  const found = new Map()
  const used = new Set()
  for (const { item, entry } of pairs) {
    if (found.has(item.id) || used.has(entry.id)) continue
    found.set(item.id, entry)
    used.add(entry.id)
  }
  return found
}

/** The entry this one repeats, or null. */
export const findRepeat = (item, entries) => findRepeats([{ ...item, id: 'one' }], entries).get('one') ?? null

const WHERE = { expense: 'as an expense', income: 'as income', investment: 'in savings and investments', saving: 'in your savings goals' }

/** "UGX 84,700 is already recorded as an expense on 12 Dec: Groceries." */
export function repeatText(entry) {
  return `UGX ${fmt(entry.amount)} is already recorded ${WHERE[entry.type]} on ${shortDate(entry.date)}: ${entry.label}.`
}

/** One message or statement draft (lib/smsImport.js) in the shape findRepeats takes; null when nothing would be added. */
export function draftItem(draft) {
  const type = draft.investment?.tx_type
  if (draft.kind === 'skip' || (draft.kind === 'investment' && type !== 'deposit' && type !== 'withdrawal')) return null
  const amount = Number(String(draft.amount).replace(/,/g, '')) || 0
  const saved = draft.kind === 'investment'
  return {
    id: draft.id,
    date: draft.date,
    amounts: [amount, amount + (draft.tx.fee || 0)],
    text: `${draft.description || ''} ${saved ? draft.investment.asset : ''}`,
    category: draft.kind === 'expense' ? draft.category : null,
    direction: draft.kind === 'income' || (saved && type === 'withdrawal') ? 'in' : 'out',
    saved,
  }
}
