/** The user's chosen display name (stored in auth user_metadata), or null. */
export function displayNameOf(user) {
  const name = String(user?.user_metadata?.display_name ?? '').trim()
  return name || null
}
