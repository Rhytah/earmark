import { useState } from 'react'
import { usePersonalSettings } from '../context/usePersonalSettings'
import { useAuth } from '../context/useAuth'
import { needsOnboarding } from '../lib/onboarding'
import OnboardingWizard from './OnboardingWizard'

/**
 * Opens first-run setup for new accounts.
 *
 * Only decides once settings have actually loaded *without error*: while loading, or
 * if loading failed, the app shows default settings, and treating those as "new user"
 * could overwrite an existing person's real budget.
 *
 * Once open it stays open until the wizard closes itself, so saving the new budget
 * (which makes needsOnboarding() false) doesn't yank away the "You're all set" step.
 */
export default function OnboardingGate() {
  const { user } = useAuth()
  const { settings, loading, error } = usePersonalSettings()
  const [open, setOpen] = useState(false)
  const [closed, setClosed] = useState(false)

  if (!open && !closed && !loading && !error && needsOnboarding(user, settings)) {
    setOpen(true)
  }

  if (!open) return null
  return (
    <OnboardingWizard
      onClose={() => {
        setOpen(false)
        setClosed(true)
      }}
    />
  )
}
