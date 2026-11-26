// Admin actions that need the Auth admin API: suspend, unsuspend, delete.
// POST { action: 'suspend' | 'unsuspend' | 'delete', userId, confirmEmail? }
//
// Rules enforced here (the portal UI is only a convenience):
//   • caller must have role 'admin' in public.admins (viewers are read-only)
//   • an admin can't act on their own account or on another admin
//     (remove the target's admins row in SQL first)
//   • delete requires confirmEmail to equal the target's email
//   • every attempt is written to admin_audit_log before acting, and its
//     result ('done' / 'failed') is recorded afterwards

import { serve } from 'https://deno.land/std@0.224.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'
import { deleteUserAndFiles } from '../_shared/accountDeletion.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const ACTIONS = new Set(['suspend', 'unsuspend', 'delete'])
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
// Supabase has no permanent ban; ~100 years is the conventional stand-in.
const SUSPEND_DURATION = '876000h'

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return reply(405, { error: 'Use POST.' })

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const apiKey = Deno.env.get('SUPABASE_ANON_KEY') || req.headers.get('apikey') || ''
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !apiKey || !serviceKey) return reply(500, { error: 'Server auth is not configured.' })

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return reply(401, { error: 'Sign in first.' })

  let body: { action?: string; userId?: string; confirmEmail?: string }
  try {
    body = await req.json()
  } catch {
    return reply(400, { error: 'Invalid request.' })
  }
  const action = String(body?.action ?? '')
  const targetId = String(body?.userId ?? '')
  if (!ACTIONS.has(action)) return reply(400, { error: 'Unknown action.' })
  if (!UUID_RE.test(targetId)) return reply(400, { error: 'Invalid user id.' })

  const authOpts = { auth: { persistSession: false, autoRefreshToken: false } }
  const userClient = createClient(supabaseUrl, apiKey, authOpts)
  const { data: me, error: meError } = await userClient.auth.getUser(token)
  if (meError || !me?.user) return reply(401, { error: 'Your session has expired. Sign in again.' })

  const admin = createClient(supabaseUrl, serviceKey, authOpts)

  const { data: myRole } = await admin.from('admins').select('role').eq('user_id', me.user.id).maybeSingle()
  if (myRole?.role !== 'admin') return reply(403, { error: 'Only full admins can do this.' })

  if (targetId === me.user.id) return reply(400, { error: "You can't do this to your own account." })

  const { data: targetAdmin } = await admin.from('admins').select('role').eq('user_id', targetId).maybeSingle()
  if (targetAdmin) {
    return reply(400, { error: 'Target is an admin. Remove their admin role in SQL first.' })
  }

  const { data: target, error: targetError } = await admin.auth.admin.getUserById(targetId)
  if (targetError || !target?.user) return reply(404, { error: 'User not found.' })
  const targetEmail = target.user.email ?? null

  if (action === 'delete') {
    const typed = String(body?.confirmEmail ?? '').trim().toLowerCase()
    if (!targetEmail || typed !== targetEmail.toLowerCase()) {
      return reply(400, { error: "Type the user's email exactly to confirm deletion." })
    }
  }

  // Audit first, so even a crash mid-action leaves a trace.
  const { data: logRow, error: logError } = await admin
    .from('admin_audit_log')
    .insert({
      admin_id: me.user.id,
      admin_email: me.user.email ?? null,
      action,
      target_user_id: targetId,
      target_email: targetEmail,
      result: 'started',
    })
    .select('id')
    .single()
  if (logError) return reply(500, { error: 'Could not write the audit log; nothing was changed.' })

  const finish = (result: 'done' | 'failed', details: Record<string, unknown> = {}) =>
    admin.from('admin_audit_log').update({ result, details }).eq('id', logRow.id)

  if (action === 'suspend' || action === 'unsuspend') {
    const { error } = await admin.auth.admin.updateUserById(targetId, {
      ban_duration: action === 'suspend' ? SUSPEND_DURATION : 'none',
    })
    if (error) {
      await finish('failed', { error: error.message })
      return reply(500, { error: `Could not ${action} the user.` })
    }
    await finish('done')
    return reply(200, { ok: true })
  }

  const result = await deleteUserAndFiles(admin, targetId)
  if (!result.ok) {
    await finish('failed', { error: result.error })
    return reply(500, { error: 'Could not delete the account. Nothing was removed.' })
  }
  await finish('done', { filesRemoved: result.filesRemoved, filesPending: result.filesPending })
  return reply(200, { ok: true, filesRemoved: result.filesRemoved, filesPending: result.filesPending })
})
