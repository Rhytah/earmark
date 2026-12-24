import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from './useAuth'
import { SpaceContext } from './spaceContext'
import { listMembers, listMyInvites, listSharedProfiles, memberLabel } from '../lib/sharedProfiles'

function storageKey(userId) {
  return `earmark:active-space:${userId}`
}

export function SpaceProvider({ children }) {
  const { user } = useAuth()
  const [profiles, setProfiles] = useState([])
  const [invites, setInvites] = useState([])
  const [members, setMembers] = useState([])
  const [loading, setLoading] = useState(true)
  const [storedId, setStoredId] = useState(() => (user?.id ? localStorage.getItem(storageKey(user.id)) : null))

  const refresh = useCallback(async () => {
    if (!user?.id) return
    try {
      const [list, mine] = await Promise.all([listSharedProfiles(), listMyInvites()])
      setProfiles(list)
      setInvites(mine)
    } catch (err) {
      // Before the shared-profiles migration is applied these calls fail; stay personal.
      console.error('[shared profiles]', err.message)
      setProfiles([])
      setInvites([])
    } finally {
      setLoading(false)
    }
  }, [user?.id])

  useEffect(() => {
    void Promise.resolve().then(() => refresh())
  }, [refresh])

  // A remembered space you've since left (or that was deleted) falls back to personal.
  // While the list loads, trust the remembered id (RLS still guards it) so the app doesn't
  // flash personal data and then switch.
  const activeSpace = profiles.find((p) => p.id === storedId) ?? null
  const activeSpaceId = loading ? storedId || null : activeSpace?.id ?? null

  useEffect(() => {
    if (!activeSpaceId) {
      void Promise.resolve().then(() => setMembers([]))
      return
    }
    let cancelled = false
    listMembers(activeSpaceId)
      .then((list) => !cancelled && setMembers(list))
      .catch(() => !cancelled && setMembers([]))
    return () => {
      cancelled = true
    }
  }, [activeSpaceId, profiles])

  const setActiveSpaceId = useCallback(
    (id) => {
      if (!user?.id) return
      if (id) localStorage.setItem(storageKey(user.id), id)
      else localStorage.removeItem(storageKey(user.id))
      setStoredId(id || null)
    },
    [user?.id],
  )

  const memberName = useCallback(
    (userId) => {
      if (userId === user?.id) return 'You'
      return memberLabel(members.find((m) => m.user_id === userId))
    },
    [members, user?.id],
  )

  const value = useMemo(
    () => ({ activeSpaceId, activeSpace, profiles, members, invites, loading, setActiveSpaceId, refresh, memberName }),
    [activeSpaceId, activeSpace, profiles, members, invites, loading, setActiveSpaceId, refresh, memberName],
  )

  return <SpaceContext.Provider value={value}>{children}</SpaceContext.Provider>
}
