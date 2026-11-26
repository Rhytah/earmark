import { createClient } from '@supabase/supabase-js'

const configuredUrl = String(import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '')
const supabaseKey = String(
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
    '',
).trim()

/** In dev, talk to Supabase via the Vite proxy (same-origin). */
function resolveSupabaseUrl() {
  if (import.meta.env.DEV && typeof window !== 'undefined') {
    return `${window.location.origin}/__supabase`
  }
  return configuredUrl
}

function assertSupabaseConfig() {
  if (!configuredUrl || !supabaseKey) {
    throw new Error(
      'Missing Supabase config. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (or VITE_SUPABASE_PUBLISHABLE_DEFAULT_KEY) in .env, then restart the Vite dev server.',
    )
  }
  if (!/^https?:\/\//i.test(configuredUrl)) {
    throw new Error(`VITE_SUPABASE_URL must be a full URL (got "${configuredUrl}").`)
  }
}

assertSupabaseConfig()

const supabaseUrl = resolveSupabaseUrl()

export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
})

/** Map low-level fetch failures into an actionable auth error. */
export function authNetworkHint(error) {
  const msg = String(error?.message || error || '')
  const status = error?.status || error?.code || ''
  if (!/failed to fetch|networkerror|load failed|cors|gateway timeout|504|503|502/i.test(`${msg} ${status}`)) {
    return null
  }
  return (
    'Supabase Auth timed out or is unreachable (often a temporary Supabase outage — check status.supabase.com). ' +
    'Also try: restart Vite after fixing .env, use an Incognito window with extensions disabled ' +
    '(wallet / ad-block extensions can break auth), and confirm the project is not paused.'
  )
}
