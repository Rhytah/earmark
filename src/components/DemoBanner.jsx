import { useState } from 'react'
import { useAuth } from '../context/useAuth'
import { isDemoUser } from '../lib/demo'

export const OPEN_SIGNUP_KEY = 'earmark:open-signup'

/** Inside the demo: say so, and offer the way out to a real account. */
export default function DemoBanner() {
  const { user, signOut } = useAuth()
  const [busy, setBusy] = useState(false)
  if (!isDemoUser(user)) return null

  const leave = async (toSignup) => {
    setBusy(true)
    try {
      if (toSignup) sessionStorage.setItem(OPEN_SIGNUP_KEY, '1')
    } catch {
      // storage unavailable — the landing page opens on sign in instead
    }
    await signOut()
  }

  return (
    <div className="demo-banner" role="status">
      <span className="demo-banner-emoji" aria-hidden>👀</span>
      <p>
        <strong>You&rsquo;re trying Earmark with sample data.</strong> Change anything you like — it&rsquo;s all pretend.
      </p>
      <div className="demo-banner-actions">
        <button type="button" className="demo-banner-cta" onClick={() => leave(true)} disabled={busy}>
          Create my own account
        </button>
        <button type="button" className="demo-banner-leave" onClick={() => leave(false)} disabled={busy}>
          Leave demo
        </button>
      </div>
    </div>
  )
}
