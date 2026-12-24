import { useEffect, useState } from 'react'
import { listMembers } from './sharedProfiles'

const cache = new Map()

/** Members of one shared profile (cached for the session). null profileId → []. */
export function useProfileMembers(profileId) {
  const [state, setState] = useState(() => ({ id: profileId, list: cache.get(profileId) ?? null }))

  useEffect(() => {
    if (!profileId) return undefined
    let cancelled = false
    listMembers(profileId)
      .then((list) => {
        cache.set(profileId, list)
        if (!cancelled) setState({ id: profileId, list })
      })
      .catch(() => !cancelled && setState({ id: profileId, list: [] }))
    return () => {
      cancelled = true
    }
  }, [profileId])

  if (!profileId) return []
  return state.id === profileId ? state.list ?? cache.get(profileId) ?? [] : cache.get(profileId) ?? []
}
