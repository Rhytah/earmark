import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useAppSettings } from '../context/useAppSettings'
import { useSpace } from '../context/useSpace'
import { useToast } from '../context/toastContext'
import { shortDate } from '../lib/budgetItemText'
import { fmt } from '../lib/constants'
import { monthBounds } from '../lib/monthReview'
import { deleteInvestmentRows, investmentRow, saveInvestmentRows } from '../lib/entryMoves'
import { suggestInvestment } from '../lib/entryRouter'
import { useExpensesRange, useInsurancePolicies, useInvestmentsRange } from '../lib/hooks'
import { addContribution, deleteContribution } from '../lib/savingsGoals'
import { goalProgress } from '../lib/savingsProgress'
import { EMERGENCY_SOURCE, findSameMoney, isEmergencyTx, lineForGoal, lineForInvestment, setAsideMoves } from '../lib/setAside'
import { policyName } from '../lib/insuranceNames'
import { useSavingsGoals } from '../lib/useSavingsGoals'

const NEW = 'new'
const pad = (n) => String(n).padStart(2, '0')
const localDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const shiftDay = (date, days) => {
  const d = new Date(`${date}T12:00:00`)
  d.setDate(d.getDate() + days)
  return localDay(d)
}
const grouped = (text) => {
  const n = Number(String(text).replace(/\D/g, '')) || 0
  return n ? fmt(n) : ''
}

/**
 * Put money away or take it back out: the one place for the emergency fund, policies,
 * unit trusts and savings goals. It never logs an expense.
 *
 * @param {string}  to   'emergency', 'goal:<id>', 'asset:<name>' or '' to ask
 * @param {boolean} out  start on "Take out"
 * @param {number}  amount  filled in to start with
 */
export default function SetAsideSheet({ to = '', out: startOut = false, amount: startAmount = 0, onClose }) {
  const { settings } = useAppSettings()
  const { activeSpaceId, activeSpace } = useSpace()
  const toast = useToast()
  const { goals, loading: goalsLoading, error: goalsError } = useSavingsGoals()
  const { transactions, loading: investmentsLoading } = useInvestmentsRange(null, null)
  const { policies } = useInsurancePolicies()

  const [out, setOut] = useState(startOut)
  const [choice, setChoice] = useState(to)
  const [newName, setNewName] = useState('')
  const [amount, setAmount] = useState(() => grouped(startAmount))
  const [date, setDate] = useState(() => localDay(new Date()))
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const day = date || localDay(new Date())
  // The whole month, and a few days either side when the date is near its start or end.
  const month = monthBounds(day.slice(0, 7))
  const [from, until] = [shiftDay(day, -5), shiftDay(day, 5)]
  const { expenses, loading: expensesLoading } = useExpensesRange(from < month.start ? from : month.start, until > month.end ? until : month.end)

  // Investments and the emergency fund are personal; a shared profile saves toward its goals.
  const own = !activeSpaceId
  const openGoals = goals.filter((g) => !g.archived || `goal:${g.id}` === to)
  const assets = useMemo(() => {
    const names = new Map()
    const add = (name) => name && !names.has(name.toLowerCase()) && names.set(name.toLowerCase(), name)
    if (to.startsWith('asset:')) add(to.slice(6))
    for (const t of transactions) if (!isEmergencyTx(t, settings)) add(String(t.asset || '').trim())
    for (const p of policies) add(policyName(p))
    return [...names.values()]
  }, [transactions, policies, settings, to])

  // With nothing chosen yet, start on the first place there is.
  const dest = choice || (own ? 'emergency' : openGoals[0] ? `goal:${openGoals[0].id}` : '')
  const goal = dest.startsWith('goal:') ? goals.find((g) => g.id === dest.slice(5)) : null
  const asset = dest === NEW ? newName.trim() : dest.startsWith('asset:') ? dest.slice(6) : ''
  const name = goal?.name ?? (dest === 'emergency' ? settings.emergency_category : asset)
  const line = goal
    ? lineForGoal(goal, settings)
    : dest === 'emergency'
      ? settings.emergency_category
      : asset
        ? lineForInvestment({ asset }, settings)
        : ''
  const planned = settings.budget.some((b) => b.category === line)
  const n = Number(amount.replace(/\D/g, '')) || 0

  const moves = useMemo(
    () => setAsideMoves({ transactions: own ? transactions : [], goals, settings }),
    [own, transactions, goals, settings],
  )
  const twin = useMemo(
    () =>
      findSameMoney({
        amount: n,
        date: day,
        place: name,
        out,
        expenses,
        moves,
        settings,
        looksSaved: (e) => Boolean(suggestInvestment({ text: e.description || '' })),
      }),
    [n, day, name, out, expenses, moves, settings],
  )
  const loading = goalsLoading || (own && investmentsLoading) || expensesLoading

  const undo = async (remove) => {
    try {
      await remove()
      toast('Undone')
    } catch (err) {
      toast({ tone: 'error', message: err.message })
    }
  }

  const submit = async (e) => {
    e.preventDefault()
    if (!name) return setError(dest === NEW ? 'Name the investment or policy.' : 'Choose where the money goes.')
    if (!n) return setError('Enter an amount above 0.')
    if (!date) return setError('Pick a date.')
    if (goal && out) {
      const { saved } = goalProgress(goal, goal.savings_contributions)
      if (n > saved) return setError(`${goal.name} only has UGX ${fmt(saved)} in it.`)
    }
    setBusy(true)
    setError('')
    try {
      let remove
      if (goal) {
        const saved = await addContribution(goal, { amount: out ? -n : n, date, note })
        remove = () => deleteContribution(saved)
      } else {
        const { ids, error: err } = await saveInvestmentRows([
          investmentRow({
            date,
            asset: name,
            tx_type: out ? 'withdrawal' : 'deposit',
            amount: n,
            notes: note.trim(),
            source: dest === 'emergency' ? EMERGENCY_SOURCE : 'manual',
          }),
        ])
        if (err) throw new Error(err.message || 'Could not save it')
        remove = async () => {
          const failed = await deleteInvestmentRows(ids)
          if (failed) throw new Error(failed.message)
        }
      }
      toast({
        message: out ? `Took UGX ${fmt(n)} out of ${name}` : `Saved UGX ${fmt(n)} in ${name}`,
        action: { label: 'Undo', onClick: () => void undo(remove) },
      })
      onClose()
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  const nowhere = !own && !goalsLoading && !openGoals.length
  const title = out ? 'Take money out' : 'Save money'

  return createPortal(
    <div className="budget-sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form className="budget-sheet" role="dialog" aria-modal="true" aria-label={title} onSubmit={(e) => void submit(e)}>
        <div className="budget-sheet-head">
          <h2>{title}</h2>
          <button type="button" className="budget-sheet-close" onClick={onClose} aria-label="Close" disabled={busy}>
            <X size={18} />
          </button>
        </div>

        <div className="budget-seg" role="group" aria-label="Save or take out">
          <button type="button" className={out ? '' : 'active'} aria-pressed={!out} onClick={() => setOut(false)}>
            Save
          </button>
          <button type="button" className={out ? 'active' : ''} aria-pressed={out} onClick={() => setOut(true)}>
            Take out
          </button>
        </div>

        {nowhere ? (
          <p className="budget-sheet-sum">
            {goalsError || `${activeSpace?.name ?? 'This profile'} has no savings goals yet. Create one on the Goals page first.`}
          </p>
        ) : (
          <>
            <label className="budget-field">
              <span>{out ? 'Take it from' : 'Put it in'}</span>
              <select value={dest} onChange={(e) => setChoice(e.target.value)}>
                {own && <option value="emergency">{settings.emergency_category}</option>}
                {openGoals.length > 0 && (
                  <optgroup label="Savings goals">
                    {openGoals.map((g) => (
                      <option key={g.id} value={`goal:${g.id}`}>{g.name}</option>
                    ))}
                  </optgroup>
                )}
                {own && (
                  <optgroup label="Investments and policies">
                    {assets.map((a) => (
                      <option key={a} value={`asset:${a}`}>{a}</option>
                    ))}
                    <option value={NEW}>Another investment or policy…</option>
                  </optgroup>
                )}
              </select>
            </label>

            {dest === NEW && (
              <label className="budget-field">
                <span>Its name</span>
                <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Sanlam unit trust" maxLength={200} />
              </label>
            )}

            <label className="budget-field">
              <span>Amount</span>
              <div className="budget-amount-input">
                <em>UGX</em>
                <input inputMode="numeric" value={amount} onChange={(e) => setAmount(grouped(e.target.value))} placeholder="0" />
              </div>
            </label>

            <label className="budget-field">
              <span>Date</span>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <label className="budget-field">
              <span>Note (optional)</span>
              <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder={out ? 'e.g. Hospital bill' : 'e.g. December'} />
            </label>

            <p className="budget-sheet-sum">
              {out
                ? 'This goes back to Left to spend. When you spend it, log the expense as usual. Don’t log it as income too.'
                : `This comes off Left to spend once and isn’t logged as an expense.${
                    line ? ` It counts in ${planned ? `your ${line} budget line` : `“${line}”, which has no budget line yet`}.` : ''
                  }`}
            </p>

            {twin && (
              <div className="item-ask" role="alert">
                <p>
                  {twin.what === 'expense'
                    ? `You already logged UGX ${fmt(n)} as an expense on ${shortDate(twin.date)} (${twin.name}). Saving this too would count it twice.`
                    : `You already recorded UGX ${fmt(n)} ${out ? 'out of' : 'for'} ${twin.name} on ${shortDate(twin.date)}. Is this different money?`}
                </p>
              </div>
            )}
            {error && <p className="budget-sheet-error" role="alert">{error}</p>}

            <div className="budget-sheet-actions">
              <button type="button" className="budget-btn budget-btn--ghost" onClick={onClose} disabled={busy}>
                Cancel
              </button>
              <button type="submit" className="budget-btn" disabled={busy || loading}>
                {busy ? 'Saving…' : twin ? 'Save it anyway' : out ? 'Take out' : 'Save'}
              </button>
            </div>
          </>
        )}
      </form>
    </div>,
    document.body,
  )
}
