import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { usePersonalSettings } from '../context/usePersonalSettings'
import { useSpace } from '../context/useSpace'
import { useToast } from '../context/toastContext'
import { normalizeBudget, withoutItems } from '../lib/sharedBudget'
import { saveSharedBudget } from '../lib/sharedProfiles'
import { Btn } from './UI'
import { confirmAction } from '../lib/confirm'

const TYPES = ['fixed', 'variable', 'savings']

/** The shared profile's own monthly budget lines. Any member can edit them. */
export default function SharedBudgetEditor({ profile }) {
  const { settings } = usePersonalSettings()
  const { refresh } = useSpace()
  const toast = useToast()
  const saved = normalizeBudget(profile.budget)
  const [rows, setRows] = useState(() => saved.map((r) => ({ ...r, amount: String(r.amount) })))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // Typing a monthly amount here makes the line a plain monthly one (periods are set on the Budget page).
  const update = (i, field, value) =>
    setRows((list) =>
      list.map((r, j) => {
        if (j !== i) return r
        if (field !== 'amount') return { ...r, [field]: value }
        return { ...r, amount: value, period: 'month', period_amount: value, timing: 'spread', due_months: [] }
      }),
    )

  const save = async (next = rows) => {
    const clean = normalizeBudget(next)
    const names = clean.map((r) => r.category.toLowerCase())
    if (new Set(names).size !== names.length) {
      setError('Each category can only appear once')
      return
    }
    setBusy(true)
    setError('')
    try {
      await saveSharedBudget(profile.id, clean)
      await refresh()
      toast(clean.length ? 'Shared budget saved' : 'Shared budget cleared')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const total = rows.reduce((s, r) => s + (Number(r.amount) || 0), 0)

  if (!rows.length) {
    return (
      <>
        <p className="shared-muted shared-help">
          No shared budget yet, so {profile.name} uses each person&apos;s own budget lines. Give it its own so everyone plans
          against the same numbers.
        </p>
        <div className="shared-actions">
          <Btn
            variant="ghost"
            onClick={() => setRows(withoutItems(settings.budget).map((b) => ({ ...b, amount: String(b.amount) })))}
          >
            Start from my budget
          </Btn>
          <Btn
            variant="ghost"
            onClick={() => setRows([{ category: 'Groceries', amount: '400000', type: 'variable', color: '#ff8c5a' }])}
          >
            Start from scratch
          </Btn>
        </div>
      </>
    )
  }

  return (
    <div className="shared-budget">
      {rows.map((r, i) => (
        <div key={i} className="shared-budget-row">
          <input
            type="color"
            value={r.color}
            onChange={(e) => update(i, 'color', e.target.value)}
            aria-label={`${r.category} colour`}
          />
          <input value={r.category} onChange={(e) => update(i, 'category', e.target.value)} aria-label="Category" />
          <input
            type="number"
            min={0}
            value={r.amount}
            onChange={(e) => update(i, 'amount', e.target.value)}
            aria-label={`${r.category} amount per month`}
          />
          <select value={r.type} onChange={(e) => update(i, 'type', e.target.value)} aria-label="Type">
            {TYPES.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          <button
            type="button"
            className="shared-icon-btn"
            onClick={() => setRows((list) => list.filter((_, j) => j !== i))}
            aria-label={`Remove ${r.category}`}
          >
            <Trash2 size={15} />
          </button>
        </div>
      ))}
      <div className="shared-muted">Total UGX {new Intl.NumberFormat('en-UG').format(total)} / month</div>
      {error && <div className="shared-error">{error}</div>}
      <div className="shared-actions">
        <Btn onClick={() => void save()} disabled={busy}>{busy ? 'Saving…' : 'Save shared budget'}</Btn>
        <Btn
          variant="ghost"
          className="shared-btn-icon"
          onClick={() => setRows((list) => [...list, { category: 'New category', amount: '100000', type: 'variable', color: '#888888' }])}
        >
          <Plus size={15} /> Add line
        </Btn>
        {saved.length > 0 && (
          <Btn
            variant="ghost"
            disabled={busy}
            onClick={async () => {
              const ok = await confirmAction({
                title: 'Remove the shared budget?',
                message: `${profile.name} goes back to using each person's own budget.`,
                confirmLabel: 'Remove',
                danger: true,
              })
              if (!ok) return
              setRows([])
              void save([])
            }}
          >
            Remove shared budget
          </Btn>
        )}
      </div>
    </div>
  )
}
