import { useMemo } from 'react'
import { ShoppingBasket } from 'lucide-react'
import { useExpensesHistory } from '../lib/hooks'
import { ITEM_HISTORY_MONTHS, formatQty, plural, previewRefills, trackBudgetItems } from '../lib/budgetItems'
import { refillText, stateLabel, untilDate } from '../lib/budgetItemText'
import ItemBar from './ItemBar'

function describe(p, today) {
  const { refill, item } = p
  const parts = []
  if (refill?.timing === 'early') {
    parts.push(`${plural(refill.early, 'day')} earlier than planned`)
    if (refill.leftover > 0) parts.push(`about ${formatQty(refill.leftover, item.unit)} should still be left`)
  } else if (refill?.timing === 'late') parts.push(`${plural(-refill.early, 'day')} after planned`)
  else if (refill?.timing === 'on-time') parts.push('right on time')
  if (p.state !== 'out') parts.push(`lasts to ${untilDate(p.runsOut, today)}`)
  return parts.join(' · ')
}

/**
 * On the expense form: tap an item that's due to fill the form in, and see what the
 * expense does to your items as you type it.
 */
export default function RefillHelper({ budget, expense, today, onPick }) {
  const { expenses, loading } = useExpensesHistory(ITEM_HISTORY_MONTHS)
  const { id, date, category, description, amount } = expense
  const typed = description.trim()
  const previews = useMemo(
    () => (loading || !typed ? [] : previewRefills(budget, expenses, { id, date, category, description: typed, amount }, today)),
    [loading, budget, expenses, id, date, category, typed, amount, today],
  )
  const due = useMemo(() => (loading || typed || !onPick ? [] : trackBudgetItems(budget, expenses, today).slice(0, 6)), [
    loading, typed, onPick, budget, expenses, today,
  ])

  if (due.length) {
    return (
      <div className="refill-picks">
        <span>Refilling something?</span>
        <div>
          {due.map((row) => (
            <button key={row.item.id} type="button" onClick={() => onPick({ category: row.category, description: refillText(row.item), price: row.item.price })}>
              {row.item.name} <small className={`item-state is-${row.state}`}>{stateLabel(row)}</small>
            </button>
          ))}
        </div>
      </div>
    )
  }
  if (!previews.length) return null
  return (
    <div className="refill-preview" aria-live="polite">
      {previews.map((p) => (
        <div key={p.item.id}>
          <span className="refill-preview-top">
            <ShoppingBasket size={14} aria-hidden />
            <strong>Refills {p.item.name}</strong>
            <span>+{p.estimated ? ' about' : ''} {formatQty(p.qty, p.item.unit)}</span>
          </span>
          <ItemBar row={p} />
          <small>{describe(p, today)}</small>
        </div>
      ))}
    </div>
  )
}
