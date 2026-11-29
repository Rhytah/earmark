import { Capacitor, registerPlugin } from '@capacitor/core'

/** True inside the iOS / Android app, false on the website. */
export const isNativeApp = Capacitor.isNativePlatform()
export const nativePlatform = Capacitor.getPlatform() // 'ios' | 'android' | 'web'

/** Android-only: reads money-related SMS. See android/.../SmsInboxPlugin.java. */
export const SmsInbox = registerPlugin('SmsInbox')

export const canReadSmsInbox = nativePlatform === 'android'
