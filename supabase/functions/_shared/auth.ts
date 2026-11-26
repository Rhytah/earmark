// Rejects requests that don't carry a valid signed-in user's token, and
// optionally enforces a per-user daily quota for paid AI calls.
// verify_jwt is off in config.toml, so each function must call this itself.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'

type Options = {
  /** Count this request against the user's daily AI quota (env AI_DAILY_LIMIT, default 30). */
  aiQuota?: boolean
}

export async function requireUser(
  req: Request,
  corsHeaders: Record<string, string>,
  options: Options = {},
): Promise<Response | null> {
  const reply = (status: number, message: string) =>
    new Response(JSON.stringify({ error: message }), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return reply(401, 'Sign in to use this feature.')

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  // Legacy anon key if the project still has one; otherwise the publishable key
  // the browser sent (works for projects that only use the newer sb_publishable_ keys).
  const apiKey = Deno.env.get('SUPABASE_ANON_KEY') || req.headers.get('apikey') || ''
  if (!supabaseUrl || !apiKey) return reply(500, 'Server auth is not configured.')

  const client = createClient(supabaseUrl, apiKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false },
  })
  const { data, error } = await client.auth.getUser(token)
  if (error || !data?.user) return reply(401, 'Your session has expired. Sign in again.')

  if (options.aiQuota) {
    const limit = Number(Deno.env.get('AI_DAILY_LIMIT') ?? 30)
    const { data: allowed, error: quotaError } = await client.rpc('consume_ai_quota', { p_limit: limit })
    if (quotaError) return reply(500, 'Could not check your daily AI limit. Try again shortly.')
    if (!allowed) return reply(429, `Daily limit of ${limit} AI scans reached. Try again tomorrow.`)
  }

  return null
}
