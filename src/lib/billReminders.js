import { LocalNotifications } from '@capacitor/local-notifications'
import { isNativeApp } from './native'
import { planBillReminders } from './recurringSchedule'

// Each kind of reminder owns a block of notification ids, so rebooking one never touches the others.
const ID_COUNT = 100
const BILL_IDS = 910000
const PLAN_IDS = 911000

/**
 * 'granted' | 'denied' | 'prompt' | 'unsupported'.
 * Phones use the Local Notifications plugin; browsers use the Notification API.
 */
export async function reminderPermission() {
  if (isNativeApp) {
    try {
      const { display } = await LocalNotifications.checkPermissions()
      return display === 'granted' ? 'granted' : display === 'denied' ? 'denied' : 'prompt'
    } catch {
      return 'unsupported'
    }
  }
  if (typeof Notification === 'undefined') return 'unsupported'
  return Notification.permission === 'default' ? 'prompt' : Notification.permission
}

export async function requestReminderPermission() {
  if (isNativeApp) {
    const { display } = await LocalNotifications.requestPermissions()
    return display === 'granted' ? 'granted' : display === 'denied' ? 'denied' : 'prompt'
  }
  if (typeof Notification === 'undefined') return 'unsupported'
  const result = await Notification.requestPermission()
  return result === 'default' ? 'prompt' : result
}

/**
 * Phones: replace every booked reminder in a block with a fresh plan, so they arrive even
 * when the app is closed. Returns how many were booked (0 without permission).
 */
async function book(base, notes) {
  if (!isNativeApp) return 0
  if ((await reminderPermission()) !== 'granted') return 0

  const { notifications: pending } = await LocalNotifications.getPending()
  const ours = pending.filter((n) => n.id >= base && n.id < base + ID_COUNT)
  if (ours.length) await LocalNotifications.cancel({ notifications: ours.map((n) => ({ id: n.id })) })

  const plan = notes.slice(0, ID_COUNT)
  if (!plan.length) return 0
  await LocalNotifications.schedule({
    notifications: plan.map((r, i) => ({
      id: base + i,
      title: r.title,
      body: r.body,
      schedule: { at: r.at },
      extra: { route: r.route },
    })),
  })
  return plan.length
}

export const bookBillReminders = (items) => book(BILL_IDS, planBillReminders(items).map((r) => ({ ...r, route: '/bills' })))

/** Refills and savings, from planNotes. */
export const bookPlanReminders = (notes) => book(PLAN_IDS, notes)

/** Phones: calls onRoute with the page to open when a reminder is tapped. Returns an unsubscribe. */
export function onReminderTap(onRoute) {
  if (!isNativeApp) return () => {}
  let handle = null
  let stopped = false
  LocalNotifications.addListener('localNotificationActionPerformed', ({ notification }) => {
    const route = notification?.extra?.route
    if (route) onRoute(route)
  })
    .then((h) => {
      if (stopped) h.remove()
      else handle = h
    })
    .catch(() => {})
  return () => {
    stopped = true
    handle?.remove()
  }
}
