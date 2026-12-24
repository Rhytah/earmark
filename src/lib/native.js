import { Capacitor, registerPlugin } from '@capacitor/core'
import { App } from '@capacitor/app'

/** True inside the iOS / Android app, false on the website. */
export const isNativeApp = Capacitor.isNativePlatform()
export const nativePlatform = Capacitor.getPlatform() // 'ios' | 'android' | 'web'

/**
 * Android-only (see android/.../SmsInboxPlugin.java):
 *   read({ since, limit }) → { messages: [{ address, body, date }] }
 *   startWatching() / stopWatching() / getStatus() → { watching, smsPermission, notifications }
 *   getPending() → { messages: [{ id, address, body, date }] }
 *   removePending({ ids })
 *   addListener('smsReceived', item)
 */
export const SmsInbox = registerPlugin('SmsInbox')

export const canReadSmsInbox = nativePlatform === 'android'

/** iPhone Shortcuts (and anything else) can hand a message over with earmark://sms?text=… */
export const SMS_LINK_PREFIX = 'earmark://sms?text='

export function smsTextFromUrl(url) {
  const s = String(url || '')
  if (!/^earmark:\/\/sms\b/i.test(s)) return null
  const m = s.match(/[?&]text=([^&#]*)/)
  if (!m) return null
  try {
    const text = decodeURIComponent(m[1].replace(/\+/g, ' ')).trim()
    return text || null
  } catch {
    return null
  }
}

/**
 * Calls onUrl with the link that launched the app and every link opened later
 * (app links and earmark:// links). Returns an unsubscribe.
 */
export function listenForAppUrls(onUrl) {
  if (!isNativeApp) return () => {}
  let handle = null
  let stopped = false
  App.getLaunchUrl()
    .then((res) => res?.url && !stopped && onUrl(res.url))
    .catch(() => {})
  App.addListener('appUrlOpen', ({ url }) => url && onUrl(url)).then((h) => {
    if (stopped) h.remove()
    else handle = h
  })
  return () => {
    stopped = true
    handle?.remove()
  }
}

/** Calls onText for the launch link and every later earmark://sms link. Returns an unsubscribe. */
export function listenForSmsLinks(onText) {
  if (!isNativeApp) return () => {}
  let handle = null
  let stopped = false
  App.getLaunchUrl()
    .then((res) => {
      const text = smsTextFromUrl(res?.url)
      if (text && !stopped) onText(text)
    })
    .catch(() => {})
  App.addListener('appUrlOpen', ({ url }) => {
    const text = smsTextFromUrl(url)
    if (text) onText(text)
  }).then((h) => {
    if (stopped) h.remove()
    else handle = h
  })
  return () => {
    stopped = true
    handle?.remove()
  }
}
