// Permanently deletes the signed-in user's account and all their data.
// Expects POST { password, confirm: "DELETE" }.
//
// Order matters for integrity:
//   1. Re-check the password, so a hijacked or left-open session can't do this.
//   2. Delete the auth user. Every app table references auth.users with
//      ON DELETE CASCADE, so all their rows go in the same database transaction.
//   3. Remove their storage files (best effort). Anything left over is picked
//      up by the scheduled storage-cleanup function as "owner_deleted".

import { serve } from 'https://deno.land/std@0.224.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const BUCKETS = ['expense-receipts', 'insurance-docs']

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
  if (!token) return reply(401, { error: 'Sign in to delete your account.' })

  let body: { password?: unknown; confirm?: unknown }
  try {
    body = await req.json()
  } catch {
    return reply(400, { error: 'Invalid request.' })
  }
  if (body?.confirm !== 'DELETE') return reply(400, { error: 'Type DELETE to confirm.' })
  if (typeof body?.password !== 'string' || !body.password) {
    return reply(400, { error: 'Enter your password to confirm.' })
  }

  const authOpts = { auth: { persistSession: false, autoRefreshToken: false } }

  // Who is calling?
  const userClient = createClient(supabaseUrl, apiKey, authOpts)
  const { data: userData, error: userError } = await userClient.auth.getUser(token)
  const user = userData?.user
  if (userError || !user) return reply(401, { error: 'Your session has expired. Sign in again.' })
  if (!user.email) return reply(400, { error: 'This account has no email/password sign-in.' })

  // Re-verify the password.
  const checkClient = createClient(supabaseUrl, apiKey, authOpts)
  const { data: signIn, error: signInError } = await checkClient.auth.signInWithPassword({
    email: user.email,
    password: body.password,
  })
  if (signInError || signIn?.user?.id !== user.id) {
    return reply(403, { error: 'Incorrect password.' })
  }

  const admin = createClient(supabaseUrl, serviceKey, authOpts)

  // Collect file paths before deleting the user (listing doesn't depend on rows).
  const paths: Record<string, string[]> = {}
  for (const bucket of BUCKETS) {
    paths[bucket] = []
    for (let offset = 0; ; offset += 1000) {
      const { data: files, error } = await admin.storage.from(bucket).list(user.id, { limit: 1000, offset })
      if (error || !files?.length) break
      paths[bucket].push(...files.filter((f) => f.id).map((f) => `${user.id}/${f.name}`))
      if (files.length < 1000) break
    }
  }

  const { error: deleteError } = await admin.auth.admin.deleteUser(user.id)
  if (deleteError) {
    return reply(500, { error: 'Could not delete the account. Nothing was removed; try again.' })
  }

  let filesRemoved = 0
  let filesPending = 0
  for (const bucket of BUCKETS) {
    const list = paths[bucket]
    for (let i = 0; i < list.length; i += 100) {
      const chunk = list.slice(i, i + 100)
      const { data: gone, error } = await admin.storage.from(bucket).remove(chunk)
      const n = error ? 0 : (gone?.length ?? 0)
      filesRemoved += n
      filesPending += chunk.length - n
    }
  }

  return reply(200, { deleted: true, filesRemoved, filesPending })
})
