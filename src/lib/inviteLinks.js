/** Reading invite tokens out of links (pure; no database). */

const TOKEN_RE = /^[a-f0-9]{32,128}$/i

/**
 * The invite token in a link, or null. Accepts https://host/invite/TOKEN,
 * earmark://invite/TOKEN and the older https://host/?invite=TOKEN.
 */
export function inviteTokenFromUrl(href) {
  try {
    const url = new URL(String(href || ''))
    const fromQuery = url.searchParams.get('invite')
    // earmark://invite/TOKEN parses with host "invite" and path "/TOKEN".
    const path = url.host === 'invite' ? `/invite${url.pathname}` : url.pathname
    const fromPath = path.match(/^\/invite\/([^/?#]+)/)?.[1]
    const token = fromPath ? decodeURIComponent(fromPath) : fromQuery
    return token && TOKEN_RE.test(token) ? token : null
  } catch {
    return null
  }
}
