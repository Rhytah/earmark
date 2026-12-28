import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useSpace } from '../context/useSpace'
import { BUDGET_GROUPS } from '../lib/budgetEdits'
import { categoryEmoji } from '../lib/categoryEmoji'
import { useAddCategory } from '../lib/useAddCategory'

const toNumber = (s) => Number(String(s).replace(/[^\d.]/g, '')) || 0
const grouped = (n) => (n ? new Intl.NumberFormat('en-US').format(n) : '')

/** Name a new category without leaving the entry you're filling in. The amount can wait. */
export default function NewCategorySheet({ spaceId = null, onAdded, onClose }) {
  const { profiles } = useSpace()
  const addCategory = useAddCategory()
  const [name, setName] = useState('')
  const [type, setType] = useState('variable')
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const space = spaceId ? profiles.find((p) => p.id === spaceId) : null

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const submit = async (e) => {
    e.preventDefault()
    e.stopPropagation()
    setBusy(true)
    setError('')
    try {
      onAdded(await addCategory(spaceId, { name, type, amount: toNumber(amount) }))
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  // Rendered on <body> so it sits above the form it was opened from.
  return createPortal(
    <div className="budget-sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form className="budget-sheet" role="dialog" aria-modal="true" aria-labelledby="new-category-title" onSubmit={submit}>
        <div className="budget-sheet-head">
          <h2 id="new-category-title">
            <span aria-hidden>{categoryEmoji(name)}</span> New category
          </h2>
          <button type="button" className="budget-sheet-close" onClick={onClose} disabled={busy} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <label className="budget-field">
          <span>Name</span>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Hair & beauty" maxLength={100} />
        </label>

        <div className="budget-field">
          <span>What kind of money is it?</span>
          <div className="budget-seg" role="radiogroup" aria-label="Kind">
            {BUDGET_GROUPS.map((g) => (
              <button
                key={g.id}
                type="button"
                role="radio"
                aria-checked={type === g.id}
                className={type === g.id ? 'active' : ''}
                onClick={() => setType(g.id)}
              >
                {g.id === 'fixed' ? 'Bills' : g.id === 'variable' ? 'Everyday' : 'Savings'}
              </button>
            ))}
          </div>
        </div>

        <label className="budget-field">
          <span>Monthly budget (optional)</span>
          <div className="budget-amount-input">
            <em>UGX</em>
            <input inputMode="numeric" value={amount} onChange={(e) => setAmount(grouped(toNumber(e.target.value)))} placeholder="0" />
          </div>
        </label>

        <p className="budget-sheet-sum">
          {space ? `Added to the ${space.name} budget, for everyone in it.` : 'Added to your budget.'} You can change it any time on the
          Budget page.
        </p>

        {error && <p className="budget-sheet-error">{error}</p>}

        <div className="budget-sheet-actions">
          <button type="button" className="budget-btn budget-btn--ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="budget-btn" disabled={busy || !name.trim()}>
            {busy ? 'Adding…' : 'Add category'}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  )
}
