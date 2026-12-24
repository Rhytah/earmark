import { useEffect, useState } from 'react'
import { BellRing, X } from 'lucide-react'
import { reminderPermission, requestReminderPermission } from '../lib/billReminders'
import { isNativeApp } from '../lib/native'
import { Btn, Card } from './UI'

const DISMISSED_KEY = 'earmark:bill-reminders-prompt-dismissed'

/** Bills page: asks once for notification permission so reminders can be booked. */
export default function BillRemindersPrompt() {
  const [permission, setPermission] = useState(null)
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISSED_KEY) === '1')

  useEffect(() => {
    let live = true
    void reminderPermission().then((p) => live && setPermission(p))
    return () => {
      live = false
    }
  }, [])

  if (dismissed || !permission || permission === 'granted' || permission === 'unsupported') return null

  const enable = async () => {
    const result = await requestReminderPermission()
    setPermission(result)
    if (result === 'granted') window.dispatchEvent(new CustomEvent('earmark:reminders-enabled'))
  }
  const dismiss = () => {
    localStorage.setItem(DISMISSED_KEY, '1')
    setDismissed(true)
  }

  return (
    <Card className="bill-reminders-prompt">
      <BellRing size={20} aria-hidden style={{ color: 'var(--accent)', flexShrink: 0 }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <strong>Get reminded before bills are due</strong>
        <p>
          {permission === 'denied'
            ? `Notifications are turned off for Earmark. Turn them on in your ${isNativeApp ? "phone's Settings" : "browser's site settings"}.`
            : isNativeApp
              ? 'A heads-up a few days early and on the day, even when the app is closed.'
              : 'Your browser can show a reminder when you open Earmark on a day a bill is due.'}
        </p>
      </div>
      {permission === 'prompt' && (
        <Btn size="sm" onClick={() => void enable()}>
          Turn on
        </Btn>
      )}
      <button type="button" className="shared-icon-btn" onClick={dismiss} aria-label="Dismiss">
        <X size={15} />
      </button>
    </Card>
  )
}
