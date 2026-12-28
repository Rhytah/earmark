import { supabase } from './supabase'
import { edgeFunctionErrorMessage } from './edgeFunctionErrors'
import { clearQueueFor } from './offlineQueue'

/**
 * Permanently deletes the signed-in user's account, data and files.
 * The server re-checks the password before deleting anything.
 */
export async function deleteAccount(password) {
  const {
    data: { user },
  } = await supabase.auth.getUser()

  const { data, error } = await supabase.functions.invoke('delete-account', {
    body: { password, confirm: 'DELETE' },
  })
  if (error || data?.error || !data?.deleted) {
    throw new Error(await edgeFunctionErrorMessage(error, data, 'Could not delete your account. Try again.'))
  }

  // Remove anything this browser cached for the user, then drop the local session
  // (the server-side session no longer exists).
  if (user?.id) {
    clearQueueFor(user.id)
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i)
        if (key && key.includes(user.id)) localStorage.removeItem(key)
      }
    } catch {
      /* storage unavailable */
    }
  }
  await supabase.auth.signOut({ scope: 'local' })
  return data
}
