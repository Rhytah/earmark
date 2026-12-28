import { monthBounds } from './monthReview'
import { ITEM_HISTORY_MONTHS, trackBudgetItems } from './budgetItems'
import { savingsToGo } from './planReminders'
import { listSavingsGoals } from './savingsGoals'
import { setAsideMoves } from './setAside'
import { supabase } from './supabase'

const PAGE = 1000

/** Your own expenses since a date, only in the given budget lines. */
async function expensesIn(categories, since) {
  const rows = []
  for (;;) {
    const { data, error } = await supabase
      .from('expenses')
      .select('id, date, category, description, amount')
      .is('shared_profile_id', null)
      .in('category', categories)
      .gte('date', since)
      .order('date')
      .order('id')
      .range(rows.length, rows.length + PAGE - 1)
    if (error) throw new Error(error.message)
    rows.push(...data)
    if (data.length < PAGE) return rows
  }
}

/** Where every item in your own budget stands today. */
export async function loadItemRows(budget, today) {
  const categories = (budget || []).filter((l) => l.items?.length).map((l) => l.category)
  if (!categories.length) return []
  const [y, m] = today.split('-').map(Number)
  const from = new Date(y, m - ITEM_HISTORY_MONTHS, 1)
  const since = `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}-01`
  return trackBudgetItems(budget, await expensesIn(categories, since), today)
}

/** Savings lines of your own budget still short of this month's plan. */
export async function loadSavingsToGo(settings, today) {
  const month = today.slice(0, 7)
  const lines = settings.budget.filter((l) => l.type === 'savings').map((l) => l.category)
  if (!lines.length) return []
  const { start, end } = monthBounds(month)
  const [expenses, goals, investments] = await Promise.all([
    expensesIn(lines, start),
    listSavingsGoals(null),
    supabase.from('investment_transactions').select('*').gte('date', start).lte('date', end),
  ])
  if (investments.error) throw new Error(investments.error.message)
  return savingsToGo({
    budget: settings.budget,
    month,
    expenses: expenses.filter((e) => e.date <= end),
    moves: setAsideMoves({ transactions: investments.data || [], goals, settings, start, end }),
  })
}
