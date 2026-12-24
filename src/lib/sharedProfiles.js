import { supabase } from './supabase'
import { getAppUrl } from './appUrl'

/**
 * Shared (collaborative) profiles: spaces several people keep expenses and income in.
 * See supabase/migrations/20261224120000_shared_profiles.sql for the rules.
 */

const PENDING_INVITE_KEY = 'earmark:pending-invite'

function fail(error, fallback) {
  if (!error) return null
  return new Error(error.message || fallback)
}

export async function listSharedProfiles() {
  const { data, error } = await supabase
    .from('shared_profiles')
    .select('id, name, created_by, created_at, shared_profile_members(user_id, role)')
    .order('created_at', { ascending: true })
  if (error) throw fail(error, 'Could not load shared profiles')
  return data || []
}

export async function createSharedProfile(name) {
  const { data, error } = await supabase.rpc('create_shared_profile', { p_name: name })
  if (error) throw fail(error, 'Could not create the shared profile')
  return data
}

export async function renameSharedProfile(profileId, name) {
  const { error } = await supabase.from('shared_profiles').update({ name: name.trim() }).eq('id', profileId)
  if (error) throw fail(error, 'Could not rename it')
}

/** Owner only. Everyone's entries in it go back to being personal. */
export async function deleteSharedProfile(profileId) {
  const { error } = await supabase.from('shared_profiles').delete().eq('id', profileId)
  if (error) throw fail(error, 'Could not delete it')
}

export async function listMembers(profileId) {
  const { data, error } = await supabase.rpc('shared_profile_members_list', { p_profile: profileId })
  if (error) throw fail(error, 'Could not load members')
  return data || []
}

/** Leave (userId = yourself) or, as owner, remove someone. Their entries go back to them. */
export async function removeMember(profileId, userId) {
  const { error } = await supabase
    .from('shared_profile_members')
    .delete()
    .eq('profile_id', profileId)
    .eq('user_id', userId)
  if (error) throw fail(error, 'Could not remove that member')
}

export async function listProfileInvites(profileId) {
  const { data, error } = await supabase
    .from('shared_profile_invites')
    .select('id, email, token, status, created_at, expires_at')
    .eq('profile_id', profileId)
    .eq('status', 'pending')
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false })
  if (error) throw fail(error, 'Could not load invites')
  return data || []
}

/** email: invite that person (they see it in the app). No email: a single-use link. */
export async function createInvite(profileId, email = null) {
  const { data, error } = await supabase.rpc('create_shared_invite', {
    p_profile: profileId,
    p_email: email || null,
  })
  if (error) throw fail(error, 'Could not create the invite')
  return data
}

export async function cancelInvite(inviteId) {
  const { error } = await supabase.from('shared_profile_invites').delete().eq('id', inviteId)
  if (error) throw fail(error, 'Could not cancel the invite')
}

/** Invites addressed to the signed-in user's email. */
export async function listMyInvites() {
  const { data, error } = await supabase.rpc('my_shared_invites')
  if (error) throw fail(error, 'Could not load invites')
  return data || []
}

export async function previewInvite(token) {
  const { data, error } = await supabase.rpc('preview_shared_invite', { p_token: token })
  if (error) throw fail(error, 'Could not open the invite')
  return data?.[0] ?? null
}

/** Returns the joined profile's id. */
export async function acceptInvite({ token = null, inviteId = null }) {
  const { data, error } = await supabase.rpc('accept_shared_invite', {
    p_token: token,
    p_invite_id: inviteId,
  })
  if (error) throw fail(error, 'Could not join')
  return data
}

export async function declineInvite(inviteId) {
  const { error } = await supabase.rpc('decline_shared_invite', { p_invite_id: inviteId })
  if (error) throw fail(error, 'Could not decline')
}

/**
 * Bring personal entries into a shared profile.
 * mode 'move': they leave your personal list. 'copy': they stay, a copy is shared.
 */
export async function importIntoProfile(profileId, { mode, kinds, from = null, to = null }) {
  const { data, error } = await supabase.rpc('import_into_shared_profile', {
    p_profile: profileId,
    p_mode: mode,
    p_kinds: kinds,
    p_from: from || null,
    p_to: to || null,
  })
  if (error) throw fail(error, 'Could not import')
  const row = data?.[0] ?? {}
  return {
    expenses: row.expenses_count ?? 0,
    income: row.income_count ?? 0,
    skippedSheet: row.skipped_sheet_count ?? 0,
  }
}

// ── Invite links ────────────────────────────────────────────────────────────

export function inviteLink(token) {
  const base = getAppUrl() || window.location.origin
  return `${base}/?invite=${encodeURIComponent(token)}`
}

/**
 * Invite links open the app at /?invite=TOKEN, maybe before the person has an account.
 * Keep the token until they're signed in, then the app offers to join.
 */
export function captureInviteFromUrl() {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  const token = url.searchParams.get('invite')
  if (!token || !/^[a-f0-9]{32,128}$/i.test(token)) return
  localStorage.setItem(PENDING_INVITE_KEY, token)
  url.searchParams.delete('invite')
  window.history.replaceState({}, document.title, url.pathname + url.search + url.hash)
}

export function pendingInviteToken() {
  return localStorage.getItem(PENDING_INVITE_KEY)
}

export function clearPendingInviteToken() {
  localStorage.removeItem(PENDING_INVITE_KEY)
}

/** Name to show for a member: display name, else the start of their email. */
export function memberLabel(member) {
  if (!member) return 'Someone'
  if (member.display_name) return member.display_name
  return String(member.email || '').split('@')[0] || 'Someone'
}

/** Toast text for an import result. */
export function importSummary({ expenses, income, skippedSheet }) {
  const parts = []
  if (expenses) parts.push(`${expenses} expense${expenses === 1 ? '' : 's'}`)
  if (income) parts.push(`${income} income entr${income === 1 ? 'y' : 'ies'}`)
  let msg = parts.length ? `Brought in ${parts.join(' and ')}` : 'Nothing new to bring in'
  if (skippedSheet) msg += ` · ${skippedSheet} Google Sheet row${skippedSheet === 1 ? '' : 's'} skipped (copy those instead)`
  return msg
}
