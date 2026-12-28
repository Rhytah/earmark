import { supabase } from './supabase'
import { recordedEntries } from './statementMatch'

const PAGE = 1000

async function readAll(build) {
  const rows = []
  for (;;) {
    const { data, error } = await build().order('date').order('id').range(rows.length, rows.length + PAGE - 1)
    if (error) throw new Error(error.message)
    rows.push(...data)
    if (data.length < PAGE) return rows
  }
}

const shift = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/**
 * What you logged or paid around these dates, in every space: the statement is yours, and
 * a payment from it may be in a shared budget. With `spaceId`, also what others logged in
 * that shared profile (marked `other`), unless it says someone else paid; `everyone` keeps those too.
 */
export async function loadRecordedEntries(userId, start, end, { spaceId = null, everyone = false } = {}) {
  const from = shift(start, -7)
  const to = shift(end, 7)
  const whose = `user_id.eq.${userId},paid_by.eq.${userId}${spaceId ? `,shared_profile_id.eq.${spaceId}` : ''}`
  const [expenses, income, investments, contributions] = await Promise.all([
    readAll(() => supabase.from('expenses').select('*').or(whose).gte('date', from).lte('date', to)),
    readAll(() => supabase.from('income_entries').select('*').eq('user_id', userId).gte('date', from).lte('date', to)),
    readAll(() => supabase.from('investment_transactions').select('*').eq('user_id', userId).gte('date', from).lte('date', to)),
    readAll(() => supabase.from('savings_contributions').select('*, savings_goals(name)').eq('user_id', userId).gte('date', from).lte('date', to)),
  ])
  // Someone else paid for the ones left out, even though you logged them.
  const kept = expenses
    .filter((e) => everyone || !e.paid_by || e.paid_by === userId)
    .map((e) => ({ ...e, other: e.user_id !== userId && e.paid_by !== userId }))
  return recordedEntries({ expenses: kept, income, investments, contributions })
}
