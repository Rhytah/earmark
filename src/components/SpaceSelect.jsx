import { useSpace } from '../context/useSpace'

/**
 * "Save to": personal or one of your shared profiles. Renders nothing until you
 * belong to a shared profile. value null = personal.
 */
export default function SpaceSelect({ value, onChange, label = 'Save to' }) {
  const { profiles } = useSpace()
  if (!profiles.length) return null
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <label style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>{label}</label>
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">Personal (only you)</option>
        {profiles.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} (shared)
          </option>
        ))}
      </select>
    </div>
  )
}
