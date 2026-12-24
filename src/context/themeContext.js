import { createContext, useContext } from 'react'

export const ThemeContext = createContext({
  mode: 'dark',
  palette: 'midnight',
  setMode: () => {},
  setPalette: () => {},
  toggleMode: () => {},
})

/** { mode: 'light' | 'dark', palette, setMode, setPalette, toggleMode } */
export function useTheme() {
  return useContext(ThemeContext)
}
