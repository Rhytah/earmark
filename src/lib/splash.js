import { SplashScreen } from '@capacitor/splash-screen'
import { isNativeApp } from './native'

let hidden = false

/**
 * Hide the native launch splash (iOS / Android). It stays up until the app knows
 * whether someone is signed in, so there is no blank or half-drawn screen in between.
 */
export function hideSplash() {
  if (hidden || !isNativeApp) return
  hidden = true
  // Wait until the page has actually painted, so the splash never fades onto an empty screen.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      SplashScreen.hide({ fadeOutDuration: 250 }).catch(() => {})
    }),
  )
}

// Never leave someone staring at the splash if start-up stalls (e.g. no network).
if (isNativeApp) setTimeout(hideSplash, 6000)

const WELCOME_KEY = 'earmark.welcomeSeen'

export function welcomeSeen() {
  try {
    return localStorage.getItem(WELCOME_KEY) === '1'
  } catch {
    return true
  }
}

export function markWelcomeSeen() {
  try {
    localStorage.setItem(WELCOME_KEY, '1')
  } catch {
    // Seeing the tips again next time is harmless.
  }
}
