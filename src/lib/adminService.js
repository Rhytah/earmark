import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { edgeFunctionErrorMessage } from './edgeFunctionErrors'

/**
 * The signed-in user's admin role: 'admin', 'viewer', or null.
 * UI only — every admin function re-checks the role on the server.
 */
export function useAdminRole(userId) {
  // Result is tagged with the user it was fetched for, so a different user
  // never sees a stale role while the new lookup is in flight.
  const [result, setResult] = useState({ userId: null, role: null })

  useEffect(() => {
    if (!userId) return undefined
    let cancelled = false
    supabase
      .from('admins')
      .select('role')
      .eq('user_id', userId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) console.error('[supabase admins]', error.message, error)
        setResult({ userId, role: data?.role ?? null })
      })
    return () => {
      cancelled = true
    }
  }, [userId])

  if (!userId) return { role: null, loading: false }
  if (result.userId !== userId) return { role: null, loading: true }
  return { role: result.role, loading: false }
}

export async function fetchAdminStats() {
  const { data, error } = await supabase.rpc('admin_stats')
  if (error) throw error
  return data
}

export async function fetchAdminUsers({ search = '', limit = 50, offset = 0 } = {}) {
  const { data, error } = await supabase.rpc('admin_list_users', {
    p_search: search || null,
    p_limit: limit,
    p_offset: offset,
  })
  if (error) throw error
  return { users: data || [], total: Number(data?.[0]?.total_count ?? 0) }
}

export async function fetchAuditLog(limit = 50) {
  const { data, error } = await supabase
    .from('admin_audit_log')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw error
  return data || []
}

/** dailyLimit: number, or null to return to the app default. */
export async function setUserAiLimit(userId, dailyLimit, clearToday = false) {
  const { error } = await supabase.rpc('admin_set_ai_limit', {
    p_user_id: userId,
    p_daily_limit: dailyLimit,
    p_clear_today: clearToday,
  })
  if (error) throw error
}

/** action: 'suspend' | 'unsuspend' | 'delete' (delete needs confirmEmail). */
export async function runAdminAction(action, userId, confirmEmail) {
  const { data, error } = await supabase.functions.invoke('admin-actions', {
    body: { action, userId, confirmEmail },
  })
  if (error || data?.error || !data?.ok) {
    throw new Error(await edgeFunctionErrorMessage(error, data, `Could not ${action} this user.`))
  }
  return data
}
