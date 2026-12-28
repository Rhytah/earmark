import { supabase } from './supabase'

function fail(error, fallback) {
  return new Error(error?.message || fallback)
}

function changed() {
  window.dispatchEvent(new CustomEvent('earmark:goals-changed'))
}

/** Goals in a space (personal: spaceId null) with their contributions, newest first. */
export async function listSavingsGoals(spaceId) {
  let q = supabase.from('savings_goals').select('*, savings_contributions(*)')
  q = spaceId ? q.eq('shared_profile_id', spaceId) : q.is('shared_profile_id', null)
  const { data, error } = await q.order('archived').order('created_at')
  if (error) throw fail(error, 'Could not load savings goals')
  return (data || []).map((g) => ({
    ...g,
    savings_contributions: [...(g.savings_contributions || [])].sort(
      (a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at),
    ),
  }))
}

export async function saveSavingsGoal(goal) {
  const { id, ...fields } = goal
  const { error } = id
    ? await supabase.from('savings_goals').update(fields).eq('id', id)
    : await supabase.from('savings_goals').insert(fields)
  if (error) throw fail(error, 'Could not save the goal')
  changed()
}

export async function deleteSavingsGoal(id) {
  const { error } = await supabase.from('savings_goals').delete().eq('id', id)
  if (error) throw fail(error, 'Could not delete the goal')
  changed()
}

/**
 * Add money (or take it out: negative amount). Money in a goal is set aside, not spent,
 * so no expense is logged. Resolves to the saved row.
 */
export async function addContribution(goal, { amount, date, note = '' }) {
  const { data, error } = await supabase
    .from('savings_contributions')
    .insert({ goal_id: goal.id, amount, date, note: note.trim() })
    .select()
    .single()
  if (error) throw fail(error, 'Could not save it')
  changed()
  return data
}

export async function deleteContribution(c) {
  const { error } = await supabase.from('savings_contributions').delete().eq('id', c.id)
  if (error) throw fail(error, 'Could not remove it')
  if (c.expense_id) {
    await supabase.from('expenses').delete().eq('id', c.expense_id)
    window.dispatchEvent(new CustomEvent('earmark:expenses-synced'))
  }
  changed()
}
