import { supabase } from './supabase'
import { describeSmsTx, smsDefaults } from './smsTransactions'
import { refreshCategoryMemory, suggestCategory } from './categorySuggest'
import { routeSmsTx } from './entryRouter'
import { deleteInvestmentRows, investmentRow, saveInvestmentRows } from './entryMoves'

export const INVESTMENT_KINDS = [
  ['deposit', 'Paid in'],
  ['withdrawal', 'Taken out'],
  ['dividend', 'Interest / dividend'],
]

/**
 * Editable draft for one parsed SMS transaction. opts.memory: from useCategoryMemory(), optional.
 * Money sent to (or received from) an investment provider starts as kind 'investment'.
 */
export function buildDraft(tx, id, opts) {
  const d = smsDefaults(tx, opts)
  // Paid this person or shop before? Use the category you chose then.
  if (tx.kind !== 'income' && tx.counterparty && opts.memory) {
    const tip = suggestCategory(tx.counterparty, { categories: opts.categories, memory: opts.memory })
    if (tip?.reason === 'history') d.category = tip.category
  }
  // Withdrawals move your own money into cash, so they are not spending by default.
  const route = routeSmsTx(tx, { investmentsCategory: opts.investmentsCategory })
  const kind = route ? 'investment' : tx.kind === 'transfer' ? 'skip' : tx.kind
  return {
    id,
    tx,
    kind,
    // Used when kind is (or is switched to) 'investment'.
    investment: route
      ? { asset: route.asset, tx_type: route.tx_type, suggested: true }
      : { asset: tx.counterparty || '', tx_type: tx.kind === 'income' ? 'withdrawal' : 'deposit', suggested: false },
    include: kind !== 'skip',
    date: tx.date,
    amount: tx.amount ?? '',
    description: describeSmsTx(tx),
    category: d.category,
    source: d.source,
    payment_method: d.payment_method,
  }
}

export function draftAmount(draft, includeFees) {
  const base = Number(String(draft.amount).replace(/,/g, '')) || 0
  return draft.kind === 'expense' && includeFees ? base + (draft.tx.fee || 0) : base
}

export function safeRef(ref) {
  return String(ref || '').replace(/[^A-Za-z0-9]/g, '')
}

/** Refs that already appear in saved expenses, income or investments. */
export async function findExistingRefs(refs) {
  const clean = [...new Set(refs.map(safeRef).filter((r) => r.length >= 5))].slice(0, 80)
  if (!clean.length) return new Set()
  const filter = clean.map((r) => `description.ilike."%${r}%"`).join(',')
  const [exp, inc, inv] = await Promise.all([
    supabase.from('expenses').select('description').or(filter).limit(500),
    supabase.from('income_entries').select('description').or(filter).limit(500),
    supabase.from('investment_transactions').select('trans_no').in('trans_no', clean).limit(500),
  ])
  const text = [...(exp.data || []), ...(inc.data || []), ...(inv.data || []).map((r) => ({ description: r.trans_no }))]
    .map((r) => r.description || '')
    .join('\n')
  return new Set(clean.filter((r) => text.includes(r)))
}

/**
 * Save accepted drafts: expenses to `expenses`, income to `income_entries`, investments
 * to `investment_transactions` (always personal, fees not added).
 * Returns { expenses, income, investments, error, ids } with counts actually saved.
 */
export async function saveDrafts(drafts, { includeFees = true, fallbackCategory = '', sharedProfileId = null } = {}) {
  const ok = drafts.filter((r) => r.kind !== 'skip' && r.date && draftAmount(r, includeFees) > 0)
  const expenses = ok
    .filter((r) => r.kind === 'expense')
    .map((r) => ({
      date: r.date,
      category: r.category || fallbackCategory || 'Other',
      description: String(r.description || '').trim().slice(0, 1000),
      amount: draftAmount(r, includeFees),
      payment_method: r.payment_method,
      source: 'manual',
      shared_profile_id: sharedProfileId,
    }))
  const income = ok
    .filter((r) => r.kind === 'income')
    .map((r) => ({
      date: r.date,
      source: r.source || 'Other',
      description: String(r.description || '').trim().slice(0, 1000),
      amount: draftAmount(r, includeFees),
      payment_method: r.payment_method,
      shared_profile_id: sharedProfileId,
    }))

  const investments = ok
    .filter((r) => r.kind === 'investment')
    .map((r) =>
      investmentRow({
        date: r.date,
        asset: r.investment?.asset || r.tx.counterparty || 'Investment',
        tx_type: r.investment?.tx_type || 'deposit',
        amount: draftAmount(r, false),
        notes: String(r.description || '').trim(),
        ref: safeRef(r.tx.ref),
      }),
    )

  const [expRes, incRes, invRes] = await Promise.all([
    expenses.length ? supabase.from('expenses').insert(expenses).select('id') : { error: null, data: [] },
    income.length ? supabase.from('income_entries').insert(income).select('id') : { error: null, data: [] },
    saveInvestmentRows(investments),
  ])
  const savedExpenses = expRes.error ? 0 : expenses.length
  const savedIncome = incRes.error ? 0 : income.length
  if (savedExpenses) {
    refreshCategoryMemory()
    window.dispatchEvent(new CustomEvent('earmark:expenses-synced'))
  }
  if (savedIncome) window.dispatchEvent(new CustomEvent('earmark:income-changed'))
  const savedInvestments = invRes.error ? 0 : investments.length

  let error = null
  if (expRes.error || incRes.error || invRes.error) {
    const parts = []
    if (expRes.error) parts.push(`expenses: ${expRes.error.message}`)
    if (incRes.error) parts.push(`income: ${incRes.error.message}`)
    if (invRes.error) parts.push(`investments: ${invRes.error.message}`)
    error = new Error(parts.join('; '))
  }
  return {
    expenses: savedExpenses,
    income: savedIncome,
    investments: savedInvestments,
    error,
    // Row ids, so an automatic add can be undone.
    ids: {
      expenses: (expRes.data || []).map((r) => r.id),
      income: (incRes.data || []).map((r) => r.id),
      investments: invRes.ids || [],
    },
  }
}

/** Delete rows saveDrafts just made (Undo). */
export async function undoSavedDrafts(ids) {
  const [a, b, c] = await Promise.all([
    ids.expenses?.length ? supabase.from('expenses').delete().in('id', ids.expenses) : { error: null },
    ids.income?.length ? supabase.from('income_entries').delete().in('id', ids.income) : { error: null },
    deleteInvestmentRows(ids.investments),
  ])
  window.dispatchEvent(new CustomEvent('earmark:expenses-synced'))
  window.dispatchEvent(new CustomEvent('earmark:income-changed'))
  return a.error || b.error || c || null
}
