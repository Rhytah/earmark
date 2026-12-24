/**
 * In-app replacements for window.confirm / window.prompt, drawn by <ConfirmHost />.
 *
 *   if (!(await confirmAction({ title: 'Delete rent?', message: '…', confirmLabel: 'Delete', danger: true }))) return
 *   const name = await askText({ title: 'Rename', initial: profile.name })   // null when cancelled
 *
 * Falls back to the browser's own dialogs if no host is mounted.
 */
let hostReady = false
export const markConfirmHostReady = (ready) => {
  hostReady = ready
}

function open(kind, opts) {
  if (!hostReady || typeof window === 'undefined') {
    const text = [opts.title, opts.message].filter(Boolean).join('\n\n')
    if (kind === 'text') return Promise.resolve(window.prompt(text, opts.initial ?? '') ?? null)
    return Promise.resolve(window.confirm(text))
  }
  return new Promise((resolve) => {
    window.dispatchEvent(new CustomEvent('earmark:confirm', { detail: { kind, opts, resolve } }))
  })
}

/** Ask a yes/no question. Resolves true when confirmed. */
export const confirmAction = (opts) => open('confirm', typeof opts === 'string' ? { title: opts } : opts)

/** Ask for a line of text. Resolves the trimmed text, or null when cancelled. */
export const askText = (opts) => open('text', opts).then((v) => (v == null ? null : String(v).trim()))
