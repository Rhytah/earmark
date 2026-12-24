import { useEffect } from 'react'
import { useAuth } from '../context/useAuth'
import { useToast } from '../context/toastContext'
import { groupBills, listRecurring, processDueRecurring } from '../lib/recurring'

const NOTIFIED_KEY = 'earmark:bills-notified-on'

/**
 * On launch and whenever the app comes back to the foreground: log auto-log bills
 * that are due, and (once a day, if notifications are allowed) list bills that need you.
 */
export default function RecurringRunner() {
  const { user } = useAuth()
  const toast = useToast()

  useEffect(() => {
    if (!user?.id) return undefined
    let running = false

    const run = async () => {
      if (running || document.visibilityState === 'hidden') return
      running = true
      try {
        const n = await processDueRecurring()
        if (n) toast(`Logged ${n} recurring ${n === 1 ? 'item' : 'items'} that came due`)

        const today = new Date().toISOString().slice(0, 10)
        const key = `${NOTIFIED_KEY}:${user.id}`
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && localStorage.getItem(key) !== today) {
          const g = groupBills(await listRecurring(null))
          const due = [...g.overdue, ...g.soon.filter((i) => i.days === 0)].filter((i) => !i.auto_log)
          if (due.length) {
            localStorage.setItem(key, today)
            const names = due.slice(0, 3).map((i) => i.name).join(', ')
            const note = new Notification('Bills due', {
              body: `${names}${due.length > 3 ? ` and ${due.length - 3} more` : ''}. Tap to mark them paid.`,
              tag: 'earmark-bills',
            })
            note.onclick = () => {
              window.focus()
              window.location.assign('/bills')
              note.close()
            }
          }
        }
      } catch {
        // Before the recurring migration is applied this fails; nothing to do.
      } finally {
        running = false
      }
    }

    void run()
    const onVisible = () => document.visibilityState === 'visible' && void run()
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [user?.id, toast])

  return null
}
