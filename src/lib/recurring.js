import { supabase } from './supabase'

export { FREQUENCIES, daysUntil, dueDate, dueLabel, groupBills, monthlyEquivalent } from './recurringSchedule'

// ── Database ────────────────────────────────────────────────────────────────

function fail(error, fallback) {
  return new Error(error?.message || fallback)
}

function changed() {
  window.dispatchEvent(new CustomEvent('earmark:recurring-changed'))
}

/** Items in a space: personal (spaceId null: yours, not shared) or one shared profile. */
export async function listRecurring(spaceId) {
  let q = supabase.from('recurring_items').select('*')
  q = spaceId ? q.eq('shared_profile_id', spaceId) : q.is('shared_profile_id', null)
  const { data, error } = await q.order('next_due', { ascending: true })
  if (error) throw fail(error, 'Could not load recurring items')
  return data || []
}

export async function saveRecurring(item) {
  const { id, ...fields } = item
  const req = id
    ? supabase.from('recurring_items').update(fields).eq('id', id)
    : supabase.from('recurring_items').insert(fields)
  const { error } = await req
  if (error) throw fail(error, 'Could not save')
  changed()
}

export async function deleteRecurring(id) {
  const { error } = await supabase.from('recurring_items').delete().eq('id', id)
  if (error) throw fail(error, 'Could not delete')
  changed()
}

function entriesChanged(kind) {
  window.dispatchEvent(new CustomEvent(kind === 'income' ? 'earmark:income-changed' : 'earmark:expenses-synced'))
  changed()
}

/** Log this occurrence (optionally with a different amount) and move to the next. Returns the new entry's id. */
export async function logRecurring(item, amount = null, date = null) {
  const { data, error } = await supabase.rpc('log_recurring_item', { p_id: item.id, p_amount: amount, p_date: date })
  if (error) throw fail(error, 'Could not log it')
  entriesChanged(item.kind)
  return data ?? null
}

/** Take back a payment just logged with logRecurring: remove the entry and make `item` due again. */
export async function undoRecurring(item, entryId) {
  const table = item.kind === 'income' ? 'income_entries' : 'expenses'
  const removed = await supabase.from(table).delete().eq('id', entryId).select('id')
  if (removed.error) throw fail(removed.error, 'Could not undo it')
  // Already deleted by hand, or not yours to delete: leave the schedule alone.
  if (!removed.data?.length) throw new Error('That entry is already gone')
  // Only step back if nothing moved the bill on since.
  const { error } = await supabase
    .from('recurring_items')
    .update({ period_index: item.period_index })
    .eq('id', item.id)
    .eq('period_index', item.period_index + 1)
  entriesChanged(item.kind)
  if (error) throw fail(error, `Removed the entry, but ${item.name} still shows as paid`)
}

export async function skipRecurring(item) {
  const { error } = await supabase.rpc('skip_recurring_item', { p_id: item.id })
  if (error) throw fail(error, 'Could not skip it')
  changed()
}

/** Log everything of yours set to auto-log that has come due. Returns the count. */
export async function processDueRecurring() {
  const { data, error } = await supabase.rpc('process_due_recurring')
  if (error) throw fail(error, 'Could not log recurring items')
  const n = Number(data) || 0
  if (n) {
    window.dispatchEvent(new CustomEvent('earmark:expenses-synced'))
    window.dispatchEvent(new CustomEvent('earmark:income-changed'))
    changed()
  }
  return n
}
