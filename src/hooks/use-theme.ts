import { useEffect, useState } from 'react'
import {
  applyTheme,
  readThemePreference,
  resolveTheme,
  saveThemePreference,
  systemTheme,
  watchSystemTheme,
  type ThemePreference,
} from '@/lib/theme'

export function useTheme() {
  const [preference, setPreference] =
    useState<ThemePreference>(readThemePreference)
  const [system, setSystem] = useState(systemTheme)
  const theme = resolveTheme(preference, system)

  useEffect(() => watchSystemTheme(() => setSystem(systemTheme())), [])
  useEffect(() => applyTheme(theme), [theme])

  return {
    theme,
    preference,
    toggle() {
      const next = theme === 'dark' ? 'light' : 'dark'
      saveThemePreference(next)
      setPreference(next)
    },
  }
}
