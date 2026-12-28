import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Trash2, X } from 'lucide-react'
import { fmt } from '../lib/constants'
import { categoryEmoji } from '../lib/categoryEmoji'
import {
  MONTH_SHORT,
  PERIODS,
  canBeDue,
  fromMonthly,
  monthlyAverage,
  monthOverride,
  normalizeLine,
  periodInfo,
  quarterlyMonths,
  withMonthOverride,
} from '../lib/budgetPeriods'
import { BUDGET_GROUPS, nextLineColor } from '../lib/budgetEdits'
import { amountToCover } from '../lib/budgetBills'
import { LineBillsEditor } from './LineBills'

const toNumber = (s) => Number(String(s).replace(/[^\d.]/g, '')) || 0
const grouped = (n) => (n ? new Intl.NumberFormat('en-US').format(n) : '')

/**
 * Add or edit one budget line: its name, kind, how often, the amount, and for
 * quarterly / yearly costs whether to spread them or pay when due.
 * `bills` is the line's row from billsByLine, when it has recurring bills.
 * `itemsMonthly` is what the items tracked in it cost a month as planned.
 * `ownMonth` is { ym, label } when that month has its own amount instead of this plan.
 * `history` is { lastMonth, average } spent per month on this line, when known.
 */
export default function BudgetLineSheet({ line, isNew: isNewProp, usedColors = [], history, itemsMonthly = 0, bills = null, ownMonth = null, onSave, onDelete, onClose, busy, error }) {
  // A line pre-filled from "Not in your budget" is still a new one.
  const isNew = isNewProp ?? !line
  const freshColor = nextLineColor(usedColors)
  const start = normalizeLine(
    line || {
      category: '',
      type: 'variable',
      period: 'month',
      period_amount: 0,
    },
  )
  const [ownAmount, setOwnAmount] = useState(() => (ownMonth ? new Intl.NumberFormat('en-US').format(monthOverride(line, ownMonth.ym)) : ''))
  const [name, setName] = useState(start.category)
  const [type, setType] = useState(start.type || 'variable')
  const [period, setPeriod] = useState(start.period)
  const [amount, setAmount] = useState(grouped(start.period_amount))
  const [timing, setTiming] = useState(start.timing)
  const [dueMonths, setDueMonths] = useState(start.due_months.length ? start.due_months : [new Date().getMonth() + 1])
  const sheetRef = useRef(null)
  const hasBills = Boolean(bills)

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    // With bills at the top, jumping to the amount would scroll them out of sight.
    if (!hasBills) sheetRef.current?.querySelector(isNew ? 'input' : '.budget-sheet-amount input')?.focus()
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, isNew, hasBills])

  const per = periodInfo(period).per
  const value = toNumber(amount)
  const draft = { period, period_amount: value, timing: canBeDue(period) ? timing : 'spread', due_months: dueMonths }
  const monthly = monthlyAverage(draft)

  const changePeriod = (next) => {
    // Keep the same money: 400,000 a month becomes about 92,308 a week.
    if (value > 0) setAmount(grouped(fromMonthly(monthlyAverage({ period, period_amount: value }), next)))
    setPeriod(next)
    if (next === 'quarter') setDueMonths((m) => quarterlyMonths(m[0]))
    if (next === 'year') setDueMonths((m) => m.slice(0, 1))
  }

  const pickMonth = (m) => setDueMonths(period === 'quarter' ? quarterlyMonths(m) : [m])

  const suggestions = [
    itemsMonthly > 0 && { label: 'Your items', value: fromMonthly(itemsMonthly, period) },
    history?.lastMonth > 0 && { label: 'Last month', value: fromMonthly(history.lastMonth, period) },
    history?.average > 0 && { label: '3-month average', value: fromMonthly(history.average, period) },
  ].filter(Boolean)

  // Follows the amount as it's typed, so raising it clears the warning.
  const billsShort = bills && bills.monthly - monthly > Math.max(1, bills.monthly * 0.005)

  const submit = (e) => {
    e.preventDefault()
    onSave({
      // Emptied, the month goes back to the usual plan.
      ...(ownMonth ? withMonthOverride(line, ownMonth.ym, ownAmount === '' ? null : toNumber(ownAmount)) : line || {}),
      category: name,
      type,
      color: start.color || freshColor,
      period,
      period_amount: value,
      timing: draft.timing,
      due_months: draft.timing === 'due' ? dueMonths : [],
    })
  }

  // Rendered on <body> so the page's entrance animations and stacking never touch it.
  return createPortal(
    <div className="budget-sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        ref={sheetRef}
        className="budget-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="budget-sheet-title"
        onSubmit={submit}
      >
        <div className="budget-sheet-head">
          <h2 id="budget-sheet-title">
            <span aria-hidden>{categoryEmoji(name, line)}</span> {isNew ? 'New budget line' : `Edit ${start.category}`}
          </h2>
          <button type="button" className="budget-sheet-close" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {bills && <LineBillsEditor row={bills} />}

        <label className="budget-field">
          <span>Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Groceries" maxLength={100} />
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

        <div className="budget-field">
          <span>How often do you budget for it?</span>
          <div className="budget-seg" role="radiogroup" aria-label="How often">
            {PERIODS.map((p) => (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={period === p.id}
                className={period === p.id ? 'active' : ''}
                onClick={() => changePeriod(p.id)}
              >
                {p.adjective}
              </button>
            ))}
          </div>
        </div>

        {ownMonth && (
          <label className="budget-field">
            <span>Just {ownMonth.label} (empty it to use the usual plan)</span>
            <div className="budget-amount-input">
              <em>UGX</em>
              <input inputMode="numeric" value={ownAmount} onChange={(e) => setOwnAmount(e.target.value === '0' ? '0' : grouped(toNumber(e.target.value)))} />
            </div>
          </label>
        )}
        <label className="budget-field budget-sheet-amount">
          <span>{ownMonth ? 'Usual amount' : 'Amount'} {per}</span>
          <div className="budget-amount-input">
            <em>UGX</em>
            <input inputMode="numeric" value={amount} onChange={(e) => setAmount(grouped(toNumber(e.target.value)))} placeholder="0" />
          </div>
        </label>
        {billsShort && (
          <div className="item-ask">
            <p>
              The bills in this line come to about UGX {fmt(bills.monthly)} a month. That’s UGX {fmt(bills.monthly - monthly)} more
              than you’ve planned.
            </p>
            <div>
              <button type="button" onClick={() => setAmount(grouped(amountToCover(period, bills.monthly)))}>
                Raise it to UGX {fmt(amountToCover(period, bills.monthly))} {per}
              </button>
            </div>
          </div>
        )}
        {suggestions.length > 0 && (
          <div className="budget-suggest">
            {suggestions.map((s) => (
              <button key={s.label} type="button" onClick={() => setAmount(grouped(s.value))}>
                {s.label} · UGX {fmt(s.value)}
              </button>
            ))}
          </div>
        )}

        {canBeDue(period) && (
          <div className="budget-field">
            <span>How do you pay it?</span>
            <div className="budget-timing">
              <button type="button" className={timing === 'spread' ? 'active' : ''} onClick={() => setTiming('spread')}>
                <strong>Spread it out</strong>
                <small>Set aside about UGX {fmt(monthlyAverage({ period, period_amount: value }))} every month</small>
              </button>
              <button type="button" className={timing === 'due' ? 'active' : ''} onClick={() => setTiming('due')}>
                <strong>Pay when it’s due</strong>
                <small>The whole amount counts in the {period === 'quarter' ? 'months' : 'month'} you pay</small>
              </button>
            </div>
            {timing === 'due' && (
              <div className="budget-months" role="group" aria-label="Due months">
                {MONTH_SHORT.map((m, i) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={dueMonths.includes(i + 1)}
                    className={dueMonths.includes(i + 1) ? 'active' : ''}
                    onClick={() => pickMonth(i + 1)}
                  >
                    {m}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <p className="budget-sheet-sum">
          {period === 'month'
            ? `That’s UGX ${fmt(value * 12)} a year.`
            : draft.timing === 'due'
              ? `UGX ${fmt(value)} in ${dueMonths.map((m) => MONTH_SHORT[m - 1]).join(', ')}, nothing in other months.`
              : `About UGX ${fmt(monthly)} a month, UGX ${fmt(monthly * 12)} a year.`}
        </p>

        {error && <p className="budget-sheet-error">{error}</p>}

        <div className="budget-sheet-actions">
          {!isNew && (
            <button type="button" className="budget-sheet-delete" onClick={onDelete} disabled={busy}>
              <Trash2 size={16} /> Delete
            </button>
          )}
          <button type="button" className="budget-btn budget-btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="budget-btn" disabled={busy}>
            {busy ? 'Saving…' : isNew ? 'Add line' : 'Save'}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  )
}
