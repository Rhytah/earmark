/** App origin used for Supabase email confirmation / OAuth redirects. */
export function getAppUrl() {
  const fromEnv = import.meta.env.VITE_APP_URL?.trim()
  if (fromEnv) return fromEnv.replace(/\/$/, '')
  // Inside the iOS/Android app the origin is capacitor://localhost or https://localhost, which
  // email links can't open. Set VITE_APP_URL to the website so confirmation/reset emails work.
  if (typeof window !== 'undefined' && !/^(capacitor:|https?:\/\/localhost$)/.test(window.location.origin)) {
    return window.location.origin
  }
  if (typeof window !== 'undefined' && import.meta.env.DEV) return window.location.origin
  // Undefined lets Supabase fall back to the project's Site URL.
  return undefined
}
