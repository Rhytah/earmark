import { useState } from 'react'
import { importIntoProfile } from '../lib/sharedProfiles'
import { Btn } from './UI'

/**
 * Bring your personal entries into a shared profile.
 * Used right after joining (with a "Start fresh" option) and on the Shared page.
 */
export default function SharedImportForm({ profile, onDone, onSkip, skipLabel = 'Start fresh' }) {
  const [mode, setMode] = useState('copy')
  const [kinds, setKinds] = useState({ expenses: true, income: false })
  const [range, setRange] = useState('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const chosenKinds = Object.entries(kinds)
    .filter(([, on]) => on)
    .map(([k]) => k)

  const submit = async () => {
    if (!chosenKinds.length) {
      setError('Pick expenses, income or both')
      return
    }
    if (range === 'dates' && from && to && from > to) {
      setError('The start date is after the end date')
      return
    }
    setBusy(true)
    setError('')
    try {
      const result = await importIntoProfile(profile.id, {
        mode,
        kinds: chosenKinds,
        from: range === 'dates' ? from : null,
        to: range === 'dates' ? to : null,
      })
      window.dispatchEvent(new CustomEvent('earmark:expenses-synced'))
      window.dispatchEvent(new CustomEvent('earmark:income-changed'))
      onDone?.(result)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const option = (name, value, current, set, title, help) => (
    <label className={`shared-option${current === value ? ' shared-option-on' : ''}`}>
      <input type="radio" name={name} value={value} checked={current === value} onChange={() => set(value)} />
      <span>
        <strong>{title}</strong>
        <span className="shared-option-help">{help}</span>
      </span>
    </label>
  )

  return (
    <div className="shared-import">
      <div className="shared-field-label">What to bring in</div>
      <div className="shared-checks">
        <label>
          <input
            type="checkbox"
            checked={kinds.expenses}
            onChange={(e) => setKinds((k) => ({ ...k, expenses: e.target.checked }))}
          />{' '}
          Expenses
        </label>
        <label>
          <input
            type="checkbox"
            checked={kinds.income}
            onChange={(e) => setKinds((k) => ({ ...k, income: e.target.checked }))}
          />{' '}
          Income
        </label>
      </div>

      <div className="shared-field-label">How</div>
      {option('import-mode', 'copy', mode, setMode, 'Copy', 'Keep them in your personal list too. Importing the same entry twice does nothing.')}
      {option('import-mode', 'move', mode, setMode, 'Move', `They leave your personal list and live in ${profile.name}. If you leave, they come back to you.`)}

      <div className="shared-field-label">Which dates</div>
      <div className="shared-checks">
        <label>
          <input type="radio" name="import-range" checked={range === 'all'} onChange={() => setRange('all')} /> Everything
        </label>
        <label>
          <input type="radio" name="import-range" checked={range === 'dates'} onChange={() => setRange('dates')} /> Between dates
        </label>
      </div>
      {range === 'dates' && (
        <div className="shared-dates">
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" />
          <span>to</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" />
        </div>
      )}

      <p className="form-note">
        Only your own personal entries are brought in. Others in {profile.name} will see them and can edit them.
      </p>
      {error && <div className="shared-error">{error}</div>}
      <div className="shared-actions">
        <Btn onClick={() => void submit()} disabled={busy}>
          {busy ? 'Importing…' : mode === 'move' ? 'Move entries' : 'Copy entries'}
        </Btn>
        {onSkip && (
          <Btn variant="ghost" onClick={onSkip} disabled={busy}>
            {skipLabel}
          </Btn>
        )}
      </div>
    </div>
  )
}
