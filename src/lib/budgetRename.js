import { supabase } from './supabase'
import { forgetShared } from './queryShare'

/**
 * Renaming a budget line: move past expenses and bills to the new name so history
 * stays on the line. Covers your personal rows, or one shared profile's rows.
 */
export async function renameCategoryEverywhere(from, to, sharedProfileId = null) {
  if (!from || !to || from === to) return
  const scope = (q) => (sharedProfileId ? q.eq('shared_profile_id', sharedProfileId) : q.is('shared_profile_id', null))

  const expenses = await scope(supabase.from('expenses').update({ category: to }).eq('category', from))
  if (expenses.error) throw new Error(`Renamed the line, but past expenses kept the old name: ${expenses.error.message}`)

  const bills = await scope(
    supabase.from('recurring_items').update({ category: to }).eq('category', from).eq('kind', 'expense'),
  )
  if (bills.error) console.error('[rename recurring_items]', bills.error.message)

  forgetShared('expenses')
  window.dispatchEvent(new CustomEvent('earmark:expenses-synced'))
  window.dispatchEvent(new CustomEvent('earmark:recurring-changed'))
}
