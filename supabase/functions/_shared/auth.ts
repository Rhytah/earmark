// Rejects requests that don't carry a valid signed-in user's token.
// verify_jwt is off in config.toml, so each function must call this itself.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'

export async function requireUser(
  req: Request,
  corsHeaders: Record<string, string>,
): Promise<Response | null> {
  const authHeader = req.headers.get('Authorization') ?? ''
  const token = authHeader.replace(/^Bearer\s+/i, '')
  const unauthorized = (message: string) =>
    new Response(JSON.stringify({ error: message }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })

  if (!token) return unauthorized('Sign in to use this feature.')

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  if (!supabaseUrl || !anonKey) return unauthorized('Server auth is not configured.')

  const client = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false },
  })
  const { data, error } = await client.auth.getUser(token)
  if (error || !data?.user) return unauthorized('Your session has expired. Sign in again.')
  return null
}
