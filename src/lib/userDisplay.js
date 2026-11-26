/** The user's chosen display name (stored in auth user_metadata), or null. */
export function displayNameOf(user) {
  const name = String(user?.user_metadata?.display_name ?? '').trim()
  return name || null
}

/**
 * A friendly first name: the chosen display name if set, otherwise the start of the
 * email tidied up ("amina.k@…" → "Amina"). Empty string if there's nothing usable.
 */
export function firstNameOf(user) {
  const display = displayNameOf(user)
  if (display) return display.split(' ')[0]
  const local = String(user?.email || '').split('@')[0]
  const first = local.split(/[._\-+\d]+/).find(Boolean) || ''
  return first ? first[0].toUpperCase() + first.slice(1).toLowerCase() : ''
}
