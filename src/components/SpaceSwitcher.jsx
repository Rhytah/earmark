import { useNavigate } from 'react-router-dom'
import { Users } from 'lucide-react'
import { useSpace } from '../context/useSpace'

const MANAGE = '__manage__'

/** Pick which space the app shows: Personal, or one of your shared profiles. */
export default function SpaceSwitcher({ onSwitched }) {
  const { profiles, activeSpaceId, setActiveSpaceId, invites } = useSpace()
  const navigate = useNavigate()

  if (!profiles.length && !invites.length) return null

  return (
    <label className="space-switcher">
      <span className="space-switcher-label">
        <Users size={13} /> Viewing
      </span>
      <select
        value={activeSpaceId ?? ''}
        onChange={(e) => {
          if (e.target.value === MANAGE) {
            navigate('/shared')
          } else {
            setActiveSpaceId(e.target.value || null)
          }
          onSwitched?.()
        }}
        aria-label="Choose personal or a shared profile"
      >
        <option value="">Personal</option>
        {profiles.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
        <option value={MANAGE}>{invites.length ? `Invites (${invites.length})…` : 'Manage shared…'}</option>
      </select>
    </label>
  )
}
