import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/useAuth'
import { usePersonalSettings } from '../context/usePersonalSettings'
import { bookPlanReminders, reminderPermission } from '../lib/billReminders'
import { isNativeApp } from '../lib/native'
import { loadItemRows, loadSavingsToGo } from '../lib/planReminderData'
import { noteForToday, planNotes } from '../lib/planReminders'
import { normalizeTrackingReminders, todayDateStr } from '../lib/trackingReminders'

const EVENTS = ['earmark:expenses-synced', 'earmark:investments-changed', 'earmark:goals-changed', 'earmark:reminders-enabled']

/**
 * Reminders to refill items and set money aside. Phones book them ahead, so they arrive
 * with the app closed; a browser shows at most one a day while Earmark is open.
 */
export default function PlanReminderRunner() {
  const { user } = useAuth()
  const { settings, loading } = usePersonalSettings()
  const navigate = useNavigate()

  useEffect(() => {
    if (!user?.id || loading) return undefined
    let stopped = false
    let timer = null
    const config = normalizeTrackingReminders(settings.tracking_reminders)

    const run = async () => {
      if (document.visibilityState === 'hidden' || (await reminderPermission()) !== 'granted') return
      const today = todayDateStr()
      const key = `earmark:plan-notified-on:${user.id}`
      if (!isNativeApp && localStorage.getItem(key) === today) return
      const [rows, toGo] = await Promise.all([
        config.refills ? loadItemRows(settings.budget, today) : [],
        config.savings ? loadSavingsToGo(settings, today) : [],
      ])
      if (stopped) return
      if (isNativeApp) {
        await bookPlanReminders(planNotes({ rows, budget: settings.budget, toGo, config }))
        return
      }
      const note = noteForToday({ rows, toGo, config })
      if (!note) return
      localStorage.setItem(key, today)
      const shown = new Notification(note.title, { body: note.body, tag: 'earmark-plan' })
      shown.onclick = () => {
        window.focus()
        navigate(note.route)
        shown.close()
      }
    }
    // Several changes in a row (an import, a leftover split) are handled once.
    const soon = () => {
      clearTimeout(timer)
      timer = setTimeout(() => void run().catch((err) => console.warn('[plan reminders]', err.message)), 1500)
    }

    soon()
    document.addEventListener('visibilitychange', soon)
    EVENTS.forEach((e) => window.addEventListener(e, soon))
    return () => {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', soon)
      EVENTS.forEach((e) => window.removeEventListener(e, soon))
    }
  }, [user?.id, settings, loading, navigate])

  return null
}
