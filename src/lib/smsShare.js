/**
 * Messages handed to Earmark from outside: iPhone Shortcuts / Android "Share → Earmark"
 * (earmark://sms?text=…) and, on the installed website, the share sheet (/share?text=…).
 * They wait in this queue until IncomingSmsPrompt asks whether to add them.
 */
export const LINK_QUEUE_KEY = 'earmark:sms-link-queue'

export function queueSharedSms(text) {
  const body = String(text || '').trim()
  if (!body) return
  try {
    const queue = JSON.parse(localStorage.getItem(LINK_QUEUE_KEY) || '[]')
    const list = Array.isArray(queue) ? queue : []
    if (list.some((q) => q?.body === body)) return
    list.push({ id: `link-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, body, date: Date.now(), origin: 'link' })
    localStorage.setItem(LINK_QUEUE_KEY, JSON.stringify(list))
  } catch {
    // Storage unavailable: nothing to hand over.
  }
}

/**
 * Website share target: the installed web app opens /share?title=…&text=…&url=….
 * Queue the text and send the app to its home page. Call before the router starts.
 */
export function captureWebShare() {
  if (typeof window === 'undefined' || window.location.pathname !== '/share') return
  const params = new URLSearchParams(window.location.search)
  const text = [params.get('title'), params.get('text'), params.get('url')]
    .map((s) => (s || '').trim())
    .filter(Boolean)
    .filter((s, i, all) => all.indexOf(s) === i)
    .join('\n')
  queueSharedSms(text)
  window.history.replaceState(null, '', '/')
}
