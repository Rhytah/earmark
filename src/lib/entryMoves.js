import { supabase } from './supabase'

/** Kinds where money leaves the investment (stored as negative amounts). */
const NEGATIVE = new Set(['buy', 'withdrawal', 'fee'])

/** One investment_transactions row, signed the way the Investments page stores it. */
export function investmentRow({ date, asset, tx_type = 'deposit', amount, notes = '', ref = '', source = 'manual' }) {
  const value = Math.abs(Number(amount) || 0)
  return {
    date,
    asset: String(asset || 'Investment').trim().slice(0, 200),
    tx_type,
    amount: NEGATIVE.has(tx_type) ? -value : value,
    notes: String(notes || 'Manual entry').slice(0, 2000),
    trans_no: ref ? String(ref).slice(0, 100) : null,
    source,
  }
}

function investmentsChanged() {
  window.dispatchEvent(new CustomEvent('earmark:investments-changed'))
}

/** Save investment rows (lines already saved with the same ref are skipped). Returns { ids, error }. */
export async function saveInvestmentRows(rows) {
  if (!rows?.length) return { ids: [], error: null }
  const { data, error } = await supabase.rpc('import_investment_transactions', { p_rows: rows })
  if (!error) investmentsChanged()
  return { ids: (data || []).map((r) => r.id), error }
}

export async function deleteInvestmentRows(ids) {
  if (!ids?.length) return null
  const { error } = await supabase.from('investment_transactions').delete().in('id', ids)
  if (!error) investmentsChanged()
  return error
}

/** Save one income entry. Returns { id, error }. */
export async function saveIncomeEntry(fields) {
  const { data, error } = await supabase.from('income_entries').insert(fields).select('id').single()
  if (!error) window.dispatchEvent(new CustomEvent('earmark:income-changed'))
  return { id: data?.id ?? null, error }
}

async function deleteExpense(id) {
  const { error } = await supabase.from('expenses').delete().eq('id', id)
  if (!error) window.dispatchEvent(new CustomEvent('earmark:expenses-synced'))
  return error
}

/**
 * Re-file a saved expense: write it in its new place first, then delete the expense,
 * so a failure never loses it. Returns null or an Error.
 */
export async function moveExpense(expense, destination, extra = {}) {
  if (destination === 'investment') {
    const { error } = await saveInvestmentRows([
      investmentRow({
        date: expense.date,
        asset: extra.asset,
        tx_type: extra.tx_type || 'deposit',
        amount: expense.amount,
        notes: expense.description || 'Moved from expenses',
      }),
    ])
    if (error) return new Error(error.message || 'Could not save to Investments')
  } else if (destination === 'income') {
    const { error } = await saveIncomeEntry({
      date: expense.date,
      source: extra.source || 'Other',
      description: expense.description || '',
      amount: expense.amount,
      payment_method: expense.payment_method,
      shared_profile_id: expense.shared_profile_id ?? null,
    })
    if (error) return new Error(error.message || 'Could not save to income')
  } else if (destination !== 'delete') {
    return new Error('Unknown destination')
  }
  const delErr = await deleteExpense(expense.id)
  return delErr ? new Error(`Saved in the new place, but the old expense is still there: ${delErr.message}`) : null
}

/**
 * Your own personal expenses from the last year, for the "filed in the wrong place" check.
 * Sheet rows are left out: the next sync would bring them back.
 */
export async function recentOwnExpenses(userId, days = 365) {
  const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)
  const { data, error } = await supabase
    .from('expenses')
    .select('id, date, category, description, amount, payment_method, source, user_id, shared_profile_id, receipt_path')
    .eq('user_id', userId)
    .is('shared_profile_id', null)
    .gte('date', since)
    .order('date', { ascending: false })
    .limit(2000)
  if (error) throw new Error(error.message)
  return (data || []).filter((e) => e.source !== 'google_sheet')
}
