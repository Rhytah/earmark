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

/** Log this occurrence (optionally with a different amount) and move to the next. */
export async function logRecurring(item, amount = null, date = null) {
  const { error } = await supabase.rpc('log_recurring_item', { p_id: item.id, p_amount: amount, p_date: date })
  if (error) throw fail(error, 'Could not log it')
  entriesChanged(item.kind)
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
