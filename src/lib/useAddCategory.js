import { useCallback } from 'react'
import { usePersonalSettings } from '../context/usePersonalSettings'
import { useSpace } from '../context/useSpace'
import { newCategoryLine, upsertLine } from './budgetEdits'
import { normalizeBudget, spaceSettings } from './sharedBudget'
import { saveSharedBudget } from './sharedProfiles'

/**
 * Add a category (a budget line) to your own budget, or to a shared profile's.
 * Resolves to the category's name; a name that's already there is used as it is.
 */
export function useAddCategory() {
  const { settings, loading, error, saveSettings } = usePersonalSettings()
  const { profiles, refresh } = useSpace()

  return useCallback(
    async (spaceId, fields) => {
      // Until your settings load, what's in memory is the defaults: saving would replace your budget.
      if (loading || error) throw new Error('Your budget hasn’t loaded. Check your connection and try again.')
      const space = spaceId ? profiles.find((p) => p.id === spaceId) : null
      if (spaceId && !space) throw new Error('That shared profile hasn’t loaded. Try again in a moment.')

      const budget = space ? spaceSettings(settings, space).budget : settings.budget
      const { existing, line } = newCategoryLine(budget, fields)
      if (existing) return existing
      const result = upsertLine(budget, null, line)
      if (result.error) throw new Error(result.error)

      if (space) {
        await saveSharedBudget(space.id, normalizeBudget(result.budget))
        await refresh()
      } else {
        const { error: err } = await saveSettings({ ...settings, budget: result.budget })
        if (err) throw new Error(err.message || 'Could not add the category')
      }
      return line.category
    },
    [settings, loading, error, saveSettings, profiles, refresh],
  )
}
