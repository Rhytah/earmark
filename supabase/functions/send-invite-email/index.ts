// Emails a shared-profile invite to the person it's addressed to.
// Expects POST { invite_id }. The caller must be a member of the profile.
//
// Needs secrets:
//   RESEND_API_KEY      https://resend.com API key
//   INVITE_EMAIL_FROM   e.g. "Earmark <invites@your-domain.com>" (a domain verified in Resend)
//   APP_URL             public web address the invite link opens, e.g. https://earmark.example.com
// Without RESEND_API_KEY it replies { sent: false, reason: "not_configured" } and the
// app falls back to opening the inviter's own mail app.

import { serve } from 'https://deno.land/std@0.224.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const RESEND_COOLDOWN_MS = 10 * 60 * 1000

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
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

  let body: { invite_id?: unknown }
  try {
    body = await req.json()
  } catch {
    return reply(400, { error: 'Invalid request.' })
  }
  const inviteId = typeof body?.invite_id === 'string' ? body.invite_id : ''
  if (!/^[0-9a-f-]{36}$/i.test(inviteId)) return reply(400, { error: 'Missing invite.' })

  const authOpts = { auth: { persistSession: false, autoRefreshToken: false } }
  // Read as the caller, so RLS only finds invites of profiles they belong to.
  const userClient = createClient(supabaseUrl, apiKey, {
    ...authOpts,
    global: { headers: { Authorization: `Bearer ${token}` } },
  })
  const { data: userData, error: userError } = await userClient.auth.getUser(token)
  const user = userData?.user
  if (userError || !user) return reply(401, { error: 'Your session has expired. Sign in again.' })

  const { data: invite, error: inviteError } = await userClient
    .from('shared_profile_invites')
    .select('id, email, token, status, expires_at, emailed_at, shared_profiles(name)')
    .eq('id', inviteId)
    .maybeSingle()
  if (inviteError || !invite) return reply(404, { error: 'Invite not found.' })
  if (!invite.email) return reply(400, { error: 'This invite is a link; share it yourself.' })
  if (invite.status !== 'pending' || new Date(invite.expires_at) <= new Date()) {
    return reply(400, { error: 'This invite has expired or was already used.' })
  }
  if (invite.emailed_at && Date.now() - new Date(invite.emailed_at).getTime() < RESEND_COOLDOWN_MS) {
    return reply(429, { error: 'Already emailed a few minutes ago.' })
  }

  const resendKey = Deno.env.get('RESEND_API_KEY')
  const from = Deno.env.get('INVITE_EMAIL_FROM')
  const appUrl = (Deno.env.get('APP_URL') || '').replace(/\/$/, '')
  if (!resendKey || !from || !appUrl) return reply(200, { sent: false, reason: 'not_configured' })

  // deno-lint-ignore no-explicit-any
  const profileName = String((invite as any).shared_profiles?.name || 'a shared profile')
  const inviter = String(user.user_metadata?.display_name || user.email || 'Someone')
  const link = `${appUrl}/invite/${encodeURIComponent(invite.token)}`

  const text =
    `${inviter} invited you to "${profileName}" on Earmark, to track spending together.\n\n` +
    `Join: ${link}\n\nNew to Earmark? Sign up with this email address (${invite.email}) and the invite will be waiting.\n` +
    `The invite expires on ${new Date(invite.expires_at).toDateString()}.`
  const html = `
    <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:480px;margin:auto;padding:24px;color:#1b1d29">
      <h2 style="margin:0 0 12px">Join ${escapeHtml(profileName)} on Earmark</h2>
      <p style="line-height:1.5"><strong>${escapeHtml(inviter)}</strong> invited you to track expenses and income together.</p>
      <p style="margin:24px 0">
        <a href="${escapeHtml(link)}" style="background:#5b8cff;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:600">Join ${escapeHtml(profileName)}</a>
      </p>
      <p style="line-height:1.5;color:#666;font-size:13px">New to Earmark? Sign up with <strong>${escapeHtml(invite.email)}</strong> and the invite will be waiting. It expires on ${escapeHtml(new Date(invite.expires_at).toDateString())}.</p>
    </div>`

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from,
      to: [invite.email],
      subject: `${inviter} invited you to ${profileName} on Earmark`,
      text,
      html,
    }),
  })
  if (!res.ok) {
    console.error('[send-invite-email] resend', res.status, await res.text())
    return reply(502, { error: 'The email service refused the message. Share the link instead.' })
  }

  // Record it with the service role (members can't write invites directly).
  const admin = createClient(supabaseUrl, serviceKey, authOpts)
  await admin.from('shared_profile_invites').update({ emailed_at: new Date().toISOString() }).eq('id', invite.id)

  return reply(200, { sent: true })
})
