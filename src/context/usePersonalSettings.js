import { useContext } from 'react'
import { PersonalSettingsContext } from './settingsContext'

/**
 * Your own settings, whatever space you're viewing. Anything that saves settings must
 * use this, never useAppSettings, or a shared profile's budget would be written into yours.
 */
export function usePersonalSettings() {
  const ctx = useContext(PersonalSettingsContext)
  if (!ctx) throw new Error('usePersonalSettings must be used within SettingsProvider')
  return ctx
}
