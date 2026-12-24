import { useAuth } from '../context/useAuth'
import { fmt } from '../lib/constants'
import { memberLabel } from '../lib/sharedProfiles'
import { customShareTotals, equalShares } from '../lib/settleUp'

/**
 * "Paid by" and "Split" for an expense in a shared profile.
 * value: { paid_by, mode: 'equal' | 'custom' | 'none', shares: { userId: '1000' } }
 */
export default function SplitFields({ members, amount, value, onChange }) {
  const { user } = useAuth()
  if (!members.length) return null
  const label = (m) => (m.user_id === user?.id ? 'You' : memberLabel(m))
  const set = (patch) => onChange({ ...value, ...patch })
  const { total, diff } = customShareTotals(value.shares, amount)

  const fieldLabel = { fontSize: 12, color: 'var(--muted)', fontWeight: 600 }

  return (
    <div className="split-fields">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <label style={fieldLabel}>Paid by</label>
        <select value={value.paid_by || user?.id} onChange={(e) => set({ paid_by: e.target.value })}>
          {members.map((m) => (
            <option key={m.user_id} value={m.user_id}>
              {label(m)}
            </option>
          ))}
        </select>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <label style={fieldLabel}>Split</label>
        <select
          value={value.mode}
          onChange={(e) => {
            const mode = e.target.value
            set(
              mode === 'custom' && !Object.keys(value.shares || {}).length
                ? { mode, shares: equalShares(amount, members.map((m) => m.user_id)) }
                : { mode },
            )
          }}
        >
          <option value="equal">Equally between everyone</option>
          <option value="custom">Custom amounts</option>
          <option value="none">Don&apos;t split (the payer covers it)</option>
        </select>
      </div>
      {value.mode === 'custom' && (
        <div className="split-custom">
          {members.map((m) => (
            <label key={m.user_id} className="split-custom-row">
              <span>{label(m)}</span>
              <input
                type="number"
                min={0}
                inputMode="numeric"
                value={value.shares?.[m.user_id] ?? ''}
                onChange={(e) => set({ shares: { ...value.shares, [m.user_id]: e.target.value } })}
                aria-label={`${label(m)}'s share`}
              />
            </label>
          ))}
          <div className={`split-custom-total${Math.abs(diff) > 1 ? ' split-custom-off' : ''}`}>
            {Math.abs(diff) <= 1
              ? `Adds up to UGX ${fmt(total)}`
              : diff > 0
                ? `UGX ${fmt(diff)} still to assign`
                : `UGX ${fmt(-diff)} too much`}
            <button
              type="button"
              className="inline-link"
              onClick={() => set({ shares: equalShares(amount, members.map((m) => m.user_id)) })}
            >
              Split evenly
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
