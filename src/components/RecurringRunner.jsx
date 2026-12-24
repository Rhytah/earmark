import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/useAuth'
import { useToast } from '../context/toastContext'
import { groupBills, listRecurring, processDueRecurring } from '../lib/recurring'
import { bookBillReminders, onReminderTap, reminderPermission } from '../lib/billReminders'
import { isNativeApp } from '../lib/native'

const NOTIFIED_KEY = 'earmark:bills-notified-on'

/**
 * On launch and whenever the app comes back to the foreground: log auto-log bills
 * that are due, then
 *  - on phones, book reminders ahead of time so they arrive with the app closed;
 *  - in a browser, show one notification a day for bills that need you (browsers
 *    can only notify while the page is open).
 * Reminders are rebooked whenever a bill is added, edited, paid or skipped.
 */
export default function RecurringRunner() {
  const { user } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()

  useEffect(() => onReminderTap((route) => navigate(route)), [navigate])

  useEffect(() => {
    if (!user?.id) return undefined
    let running = false

    const remind = async () => {
      if ((await reminderPermission()) !== 'granted') return
      const items = await listRecurring(null)
      if (isNativeApp) {
        await bookBillReminders(items)
        return
      }
      const today = new Date().toISOString().slice(0, 10)
      const key = `${NOTIFIED_KEY}:${user.id}`
      if (localStorage.getItem(key) === today) return
      const g = groupBills(items)
      const due = [...g.overdue, ...g.soon.filter((i) => i.days === 0)].filter((i) => !i.auto_log)
      if (!due.length) return
      localStorage.setItem(key, today)
      const names = due.slice(0, 3).map((i) => i.name).join(', ')
      const note = new Notification('Bills due', {
        body: `${names}${due.length > 3 ? ` and ${due.length - 3} more` : ''}. Tap to mark them paid.`,
        tag: 'earmark-bills',
      })
      note.onclick = () => {
        window.focus()
        navigate('/bills')
        note.close()
      }
    }

    const run = async () => {
      if (running || document.visibilityState === 'hidden') return
      running = true
      try {
        const n = await processDueRecurring()
        if (n) toast(`Logged ${n} recurring ${n === 1 ? 'item' : 'items'} that came due`)
        await remind()
      } catch {
        // Before the recurring migration is applied this fails; nothing to do.
      } finally {
        running = false
      }
    }

    const rebook = () => {
      if (!isNativeApp) return
      void listRecurring(null)
        .then(bookBillReminders)
        .catch(() => {})
    }

    void run()
    const onVisible = () => document.visibilityState === 'visible' && void run()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('earmark:recurring-changed', rebook)
    window.addEventListener('earmark:reminders-enabled', rebook)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('earmark:recurring-changed', rebook)
      window.removeEventListener('earmark:reminders-enabled', rebook)
    }
  }, [user?.id, toast, navigate])

  return null
}
