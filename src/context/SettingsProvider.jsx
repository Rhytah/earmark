import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { BLANK_APP_SETTINGS, DEFAULT_APP_SETTINGS } from '../lib/constants'
import { isDemoUser } from '../lib/demo'
import { mergeDefaults, normalizeGamification, rowToSettings, settingsToRow } from '../lib/settingsDb'
import { TRACKER_PRESETS, createTrackerFromPreset } from '../lib/trackers'
import { normalizeTrackingReminders } from '../lib/trackingReminders'
import { useAuth } from './useAuth'
import { AppSettingsContext, PersonalSettingsContext } from './settingsContext'

export function SettingsProvider({ children }) {
  const { user } = useAuth()
  const userId = user?.id
  const isDemo = isDemoUser(user)
  const [settings, setSettings] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    if (!userId) {
      setSettings(null)
      setLoading(false)
      return
    }

    setLoading(true)
    setError(null)
    const { data, error: fetchError } = await supabase
      .from('app_settings')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle()

    if (fetchError) {
      console.error('[app_settings]', fetchError.message, fetchError)
      setError(fetchError)
      setSettings(mergeDefaults({}))
      setLoading(false)
      return
    }

    if (!data) {
      // The sample-data demo needs its example budget and Gym habit; a real account starts empty.
      const start = isDemo
        ? { ...DEFAULT_APP_SETTINGS, trackers: [createTrackerFromPreset(TRACKER_PRESETS[0])] }
        : BLANK_APP_SETTINGS
      const row = settingsToRow(start, userId)
      const { data: created, error: insertError } = await supabase
        .from('app_settings')
        .insert(row)
        .select('*')
        .single()

      if (insertError) {
        console.error('[app_settings insert]', insertError.message, insertError)
        setError(insertError)
        setSettings(mergeDefaults({}))
      } else {
        setSettings(rowToSettings(created))
      }
      setLoading(false)
      return
    }

    setSettings(rowToSettings(data))
    setLoading(false)
  }, [userId, isDemo])

  useEffect(() => {
    void Promise.resolve().then(() => load())
  }, [load])

  useEffect(() => {
    const title = settings?.app_title?.trim()
    if (title) document.title = title
  }, [settings?.app_title])

  const saveSettings = useCallback(
    async (next) => {
      if (!userId) return { error: new Error('Not signed in') }

      const merged = mergeDefaults(next)
      const row = settingsToRow(merged, userId)
      const { error: upsertError } = await supabase.from('app_settings').upsert(row, { onConflict: 'user_id' })
      if (upsertError) {
        console.error('[app_settings upsert]', upsertError.message, upsertError)
        return { error: upsertError }
      }
      setSettings(merged)
      return { error: null }
    },
    [userId],
  )

  const saveGamification = useCallback(
    async (gamification) => {
      if (!userId) return { error: new Error('Not signed in') }

      const normalized = normalizeGamification(gamification)
      const { error: updateError } = await supabase
        .from('app_settings')
        .update({ gamification: normalized, updated_at: new Date().toISOString() })
        .eq('user_id', userId)

      if (updateError) {
        console.error('[app_settings gamification]', updateError.message, updateError)
        return { error: updateError }
      }

      setSettings((prev) => ({
        ...(prev ?? BLANK_APP_SETTINGS),
        gamification: normalized,
      }))
      return { error: null }
    },
    [userId],
  )

  const saveTrackingReminders = useCallback(
    async (trackingReminders) => {
      if (!userId) return { error: new Error('Not signed in') }

      const normalized = normalizeTrackingReminders(trackingReminders)
      const { error: updateError } = await supabase
        .from('app_settings')
        .update({ tracking_reminders: normalized, updated_at: new Date().toISOString() })
        .eq('user_id', userId)

      if (updateError) {
        console.error('[app_settings tracking_reminders]', updateError.message, updateError)
        return { error: updateError }
      }

      setSettings((prev) => ({
        ...(prev ?? BLANK_APP_SETTINGS),
        tracking_reminders: normalized,
      }))
      return { error: null }
    },
    [userId],
  )

  const value = useMemo(
    () => ({
      settings: settings ?? BLANK_APP_SETTINGS,
      loading,
      error,
      reload: load,
      saveSettings,
      saveGamification,
      saveTrackingReminders,
    }),
    [settings, loading, error, load, saveSettings, saveGamification, saveTrackingReminders],
  )

  // Personal settings are always available; SpaceSettingsOverlay re-provides
  // AppSettingsContext with a shared profile's budget while one is open.
  return (
    <PersonalSettingsContext.Provider value={value}>
      <AppSettingsContext.Provider value={value}>{children}</AppSettingsContext.Provider>
    </PersonalSettingsContext.Provider>
  )
}
