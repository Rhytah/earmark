import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { usePersonalSettings } from '../context/usePersonalSettings'
import { useToast } from '../context/toastContext'
import { BUDGET_GROUPS } from '../lib/budgetEdits'
import { categoryEmoji } from '../lib/categoryEmoji'
import { fmt } from '../lib/constants'
import { useExpensesHistory, useInvestmentsRange, useSavingsSnapshot } from '../lib/hooks'
import { applyPlan, incomeFromNowOn, suggestPlan, usualSpending } from '../lib/incomePlan'
import { goalProgress } from '../lib/savingsProgress'
import { emergencyBalance, lineForGoal, movesInMonth, setAsideMoves, withSetAside } from '../lib/setAside'
import { useSavingsGoals } from '../lib/useSavingsGoals'
import { Spinner } from './UI'

const toNumber = (text) => Number(String(text).replace(/\D/g, '')) || 0
const grouped = (n) => (n ? fmt(n) : '')

/** The new plan after an income change: this month only, or from now on. Every amount can be edited. */
export default function IncomePlanSheet({ change, month, onClose, onSaved, onUndone }) {
  const { settings, saveSettings } = usePersonalSettings()
  const toast = useToast()
  const { expenses, loading } = useExpensesHistory(4, month)
  const { transactions, loading: investmentsLoading } = useInvestmentsRange(null, null)
  const { snapshots, loading: snapshotsLoading } = useSavingsSnapshot()
  const { goals, loading: goalsLoading } = useSavingsGoals()

  const [scope, setScope] = useState('month')
  const [total, setTotal] = useState(change.projected)
  const [edits, setEdits] = useState({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const ready = !loading && !investmentsLoading && !snapshotsLoading && !goalsLoading
  const monthName = new Date(`${month}-01T00:00:00`).toLocaleString(undefined, { month: 'long' })
  const [y, m] = month.split('-').map(Number)
  const nextMonthName = new Date(y, m, 1).toLocaleString(undefined, { month: 'long' })
  const income = scope === 'month' ? change.projected : total
  const diff = income - change.expected
  const { budget } = settings

  const plan = useMemo(() => {
    if (!ready) return null
    const logged = {}
    for (const e of expenses) {
      if (String(e.date).startsWith(month)) logged[e.category] = (logged[e.category] || 0) + (Number(e.amount) || 0)
    }
    const spent = withSetAside(logged, movesInMonth(setAsideMoves({ transactions, goals, settings }), month))
    // Extra money: the emergency fund until it's full, then goals still being saved for.
    const saved = emergencyBalance({ snapshot: snapshots[snapshots.length - 1], transactions, settings })
    const extraLines = [
      ...(saved < Number(settings.emergency_fund_target) ? [settings.emergency_category] : []),
      ...goals
        .filter((g) => !g.archived && goalProgress(g, g.savings_contributions).status !== 'done')
        .map((g) => lineForGoal(g, settings)),
    ]
    return suggestPlan({
      budget, month, scope, income, diff, spent,
      usual: usualSpending(expenses, month),
      extraLines: [...new Set(extraLines)],
    })
  }, [ready, expenses, transactions, snapshots, goals, settings, budget, month, scope, income, diff])

  const amountOf = (row) => edits[row.line.category] ?? row.after
  const planned = plan ? plan.rows.reduce((s, r) => s + amountOf(r), 0) : 0
  const left = income - planned

  const pickScope = (next) => {
    setScope(next)
    setEdits({})
  }

  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    const amounts = Object.fromEntries(plan.rows.map((r) => [r.line.category, amountOf(r)]))
    const next = {
      ...settings,
      ...(scope === 'ongoing' ? incomeFromNowOn(settings, change.sources, income) : {}),
      budget: applyPlan(budget, amounts, { month, scope }),
    }
    const { error: err } = await saveSettings(next)
    if (err) {
      setError(err.message || 'Could not save your plan')
      setBusy(false)
      return
    }
    const { salary, extra_income } = settings
    toast({
      message: scope === 'month' ? `${monthName} has its new plan` : 'Your budget and expected income are updated',
      duration: 8000,
      action: {
        label: 'Undo',
        onClick: async () => {
          const { error: undoErr } = await saveSettings({ ...next, budget, salary, extra_income })
          if (!undoErr) onUndone()
          toast(undoErr ? { tone: 'error', message: 'Could not undo it' } : 'Your earlier plan is back')
        },
      },
    })
    onSaved()
  }

  const order = diff > 0 ? ['savings', 'variable', 'fixed'] : ['variable', 'savings', 'fixed']
  return createPortal(
    <div className="budget-sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form className="budget-sheet" role="dialog" aria-modal="true" aria-label="Adjust your budget" onSubmit={(e) => void save(e)}>
        <div className="budget-sheet-head">
          <h2>Adjust your budget</h2>
          <button type="button" className="budget-sheet-close" onClick={onClose} aria-label="Close" disabled={busy}>
            <X size={18} />
          </button>
        </div>

        <div className="budget-field">
          <span>How long will this last?</span>
          <div className="budget-seg" role="group" aria-label="How long will this last">
            <button type="button" className={scope === 'month' ? 'active' : ''} aria-pressed={scope === 'month'} onClick={() => pickScope('month')}>
              Just {monthName}
            </button>
            <button type="button" className={scope === 'ongoing' ? 'active' : ''} aria-pressed={scope === 'ongoing'} onClick={() => pickScope('ongoing')}>
              From now on
            </button>
          </div>
        </div>

        {scope === 'ongoing' && (
          <label className="budget-field">
            <span>Income you expect each month</span>
            <div className="budget-amount-input">
              <em>UGX</em>
              <input
                inputMode="numeric"
                value={grouped(total)}
                onChange={(e) => {
                  setTotal(toNumber(e.target.value))
                  setEdits({})
                }}
              />
            </div>
          </label>
        )}

        {!plan ? (
          <Spinner />
        ) : (
          <>
            <p className="budget-sheet-sum">
              {scope === 'month' ? `Your usual plan comes back in ${nextMonthName}. ` : ''}
              {diff < 0
                ? plan.plannedBefore <= income
                  ? 'Your plan still fits this income, so nothing has to change.'
                  : 'Bills stay as they are. Everyday spending goes down first, then savings only if needed.'
                : plan.planned > plan.plannedBefore
                  ? 'Your lines stay as they are. The extra is suggested for savings. Move it wherever you like.'
                  : 'Your lines stay as they are. Add the extra wherever you like, or leave it unplanned.'}
            </p>

            {order.map((type) => {
              const rows = plan.rows.filter((r) => r.type === type)
              if (!rows.length) return null
              return (
                <fieldset key={type} className="plan-group">
                  <legend>{BUDGET_GROUPS.find((g) => g.id === type).label}</legend>
                  {rows.map((r) => {
                    const c = r.line.category
                    const now = amountOf(r)
                    return (
                      <label key={c} className="plan-row">
                        <span aria-hidden>{categoryEmoji(c, r.line)}</span>
                        <span className="plan-row-name">
                          <strong>{c}</strong>
                          {now !== r.before && <small>was UGX {fmt(r.before)}</small>}
                        </span>
                        <input
                          inputMode="numeric"
                          className={now === r.before ? '' : 'is-changed'}
                          value={grouped(now)}
                          placeholder="0"
                          onChange={(e) => setEdits((x) => ({ ...x, [c]: toNumber(e.target.value) }))}
                          aria-label={`${c}, UGX`}
                        />
                      </label>
                    )
                  })}
                </fieldset>
              )
            })}

            <p className={left < 0 ? 'budget-sheet-error' : 'budget-sheet-sum'} role="status">
              UGX {fmt(planned)} planned of UGX {fmt(income)}.{' '}
              {left < 0 ? `That’s UGX ${fmt(-left)} more than you’ll have.` : left > 0 ? `UGX ${fmt(left)} not planned yet.` : 'Every shilling has a job.'}
            </p>
          </>
        )}

        {error && <p className="budget-sheet-error" role="alert">{error}</p>}
        <div className="budget-sheet-actions">
          <button type="button" className="budget-btn budget-btn--ghost" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="budget-btn" disabled={busy || !plan || !(income > 0)}>{busy ? 'Saving…' : 'Save plan'}</button>
        </div>
      </form>
    </div>,
    document.body,
  )
}
