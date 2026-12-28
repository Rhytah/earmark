import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../context/useAuth'
import { useSpace } from '../context/useSpace'
import { monthBounds } from './monthReview'
import { pendingRows } from './offlineQueue'
import { findRepeat } from './repeats'
import { recordedEntries } from './statementMatch'
import { loadRecordedEntries } from './statementRecords'

const CHANGES = ['earmark:expenses-synced', 'earmark:income-changed', 'earmark:investments-changed', 'earmark:goals-changed', 'earmark:offline-queue']
const NONE = []

function load(userId, spaceId, first, last) {
  return loadRecordedEntries(userId, monthBounds(first).start, monthBounds(last).end, { spaceId, everyone: true })
}

/** One look, for things that are added with a single tap. The entry `item` repeats, or null (also when it can't check). */
export async function checkRepeat(item, { userId, spaceId }) {
  if (!item?.date || !userId) return null
  const month = item.date.slice(0, 7)
  try {
    return findRepeat(item, await load(userId, spaceId, month, month))
  } catch {
    return null
  }
}

/**
 * Everything recorded in the months these dates fall in, to check for repeats (lib/repeats.js):
 * yours in every space, and everyone's in the space you're in. Offline, only what's waiting to sync.
 * Empty until it has loaded, and with no dates.
 */
export function useRecordedEntries(dates) {
  const { user } = useAuth()
  const { activeSpaceId } = useSpace()
  const userId = user?.id
  const months = dates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '')).map((d) => d.slice(0, 7)).sort()
  const first = months[0]
  const last = months.at(-1)
  const [entries, setEntries] = useState(NONE)

  useEffect(() => {
    if (!userId || !first) return undefined
    let live = true
    const refresh = () =>
      load(userId, activeSpaceId, first, last)
        .catch(() => NONE)
        .then((saved) => {
          if (!live) return
          const expenses = pendingRows('expenses', { spaceId: activeSpaceId })
          const income = pendingRows('income_entries', { spaceId: activeSpaceId })
          setEntries([...saved, ...recordedEntries({ expenses, income })])
        })
    void refresh()
    for (const name of CHANGES) window.addEventListener(name, refresh)
    return () => {
      live = false
      for (const name of CHANGES) window.removeEventListener(name, refresh)
    }
  }, [userId, activeSpaceId, first, last])

  return useMemo(() => (first ? entries : NONE), [first, entries])
}
