import { useContext, useMemo } from 'react'
import { AppSettingsContext, PersonalSettingsContext } from './settingsContext'
import { useSpace } from './useSpace'
import { spaceSettings } from '../lib/sharedBudget'

/**
 * While viewing a shared profile, the app sees that profile's budget, and its income
 * comes from what members log there instead of one person's salary.
 */
export function SpaceSettingsOverlay({ children }) {
  const personal = useContext(PersonalSettingsContext)
  const { activeSpace } = useSpace()

  const value = useMemo(() => {
    if (!activeSpace) return personal
    return { ...personal, settings: spaceSettings(personal.settings, activeSpace) }
  }, [personal, activeSpace])

  return <AppSettingsContext.Provider value={value}>{children}</AppSettingsContext.Provider>
}
