import { createContext } from 'react'

/** Settings as the current space sees them (a shared profile swaps in its budget). */
export const AppSettingsContext = createContext(null)

/** Your own settings, always. Use this wherever settings are edited and saved. */
export const PersonalSettingsContext = createContext(null)
