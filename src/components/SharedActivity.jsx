import { useCallback, useEffect, useState } from 'react'
import { formatDistanceToNow, parseISO } from 'date-fns'
import { fmt } from '../lib/constants'
import { recentActivity } from '../lib/sharedProfiles'
import { Spinner } from './UI'

/** What members logged most recently in a shared profile. */
export default function SharedActivity({ profile, nameOf }) {
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      setItems(await recentActivity(profile.id))
    } catch (err) {
      setError(err.message)
      setItems([])
    }
  }, [profile.id])

  useEffect(() => {
    void Promise.resolve().then(() => load())
    const reload = () => void load()
    window.addEventListener('earmark:expenses-synced', reload)
    window.addEventListener('earmark:income-changed', reload)
    return () => {
      window.removeEventListener('earmark:expenses-synced', reload)
      window.removeEventListener('earmark:income-changed', reload)
    }
  }, [load])

  if (items === null) return <Spinner />
  if (error) return <div className="shared-error">{error}</div>
  if (!items.length) return <p className="shared-muted shared-help">Nothing logged here yet.</p>

  return (
    <ul className="shared-list">
      {items.map((it) => (
        <li key={`${it.kind}-${it.id}`}>
          <span className="shared-list-main">
            <span>
              <strong>{nameOf(it.user_id)} </strong>
              {it.kind === 'expense' ? 'spent' : 'received'} UGX {fmt(it.amount)}
              {it.kind === 'expense' ? ` on ${it.description || it.category}` : ` from ${it.source}`}
            </span>
            <span className="shared-muted">{formatDistanceToNow(parseISO(it.created_at), { addSuffix: true })}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}
