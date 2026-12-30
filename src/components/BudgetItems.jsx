import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, ShoppingBasket } from 'lucide-react'
import { fmt } from '../lib/constants'
import { describePlan, formatQty, monthlyCost, plural } from '../lib/budgetItems'
import { coverText, stateLabel, untilDate } from '../lib/budgetItemText'
import { Card } from './UI'
import ItemBar from './ItemBar'

const SHOWN = 6

/** What the current refill did against the plan: early, late, finished early. */
function ItemNote({ row }) {
  const { last, finished, item } = row
  if (finished?.early > 1) return <span className="item-note is-warn">Finished {plural(finished.early, 'day')} early</span>
  if (last?.timing === 'early') {
    return (
      <span className="item-note is-warn">
        Refilled {plural(last.early, 'day')} early
        {last.leftover > 0 && <> · {last.leftoverKnown ? '' : 'about '}{formatQty(last.leftover, item.unit)} left over</>}
      </span>
    )
  }
  if (last?.timing === 'late') return <span className="item-note is-good">Lasted {plural(-last.early, 'day')} longer than planned</span>
  return null
}

function ItemRow({ row, planning, today, onOpen }) {
  // Only for a period that hasn't started: during it, what's left and the refill date say it all.
  const cover = planning.start > today ? coverText(row, planning, today) : null
  const { item, category, state, left, full, runsOut } = row
  return (
    <button type="button" className="budget-line item-row" onClick={() => onOpen(row)}>
      <span className="budget-line-main">
        <span className="budget-line-top">
          <strong>{item.name}</strong>
          <span className={`item-state is-${state}`}>{stateLabel(row)}</span>
        </span>
        <ItemBar row={row} />
        <span className="budget-line-bottom">
          <span>
            {state === 'new' || state === 'out'
              ? `${describePlan(item)} · ${category}`
              : `About ${formatQty(left, item.unit)} of ${formatQty(full, item.unit)} left`}
          </span>
          <span>{runsOut && state !== 'out' ? `refill ${untilDate(runsOut, today)}` : ''}</span>
        </span>
        <ItemNote row={row} />
        {cover && <span className="item-note item-cover">{cover.bought} {cover.plan}</span>}
      </span>
    </button>
  )
}

/** The things you buy in your budget lines, how much is left, and when to refill. */
export default function BudgetItems({ rows, planning, today, onOpen, onAdd }) {
  const [all, setAll] = useState(false)

  if (!rows.length) {
    return (
      <Card className="item-invite">
        <ShoppingBasket size={24} aria-hidden />
        <div>
          <strong>Track what you buy, not just what you spend</strong>
          <p>
            Add an item like sugar, 3 kg for a month. Your expenses refill it, and you see what’s left, when to buy again,
            and when it runs out early.
          </p>
        </div>
        <button type="button" className="budget-btn budget-btn--sm" onClick={onAdd}>
          <Plus size={15} /> Add an item
        </button>
      </Card>
    )
  }

  const due = rows.filter((r) => r.state === 'out' || r.state === 'low').length
  const monthly = rows.reduce((s, r) => s + monthlyCost(r.item), 0)
  const shown = all ? rows : rows.slice(0, SHOWN)
  return (
    <section className="budget-group" aria-labelledby="budget-items">
      <div className="budget-group-head">
        <div>
          <h2 id="budget-items">Items and refills</h2>
          <p>
            {due ? `${plural(due, 'item')} to refill soon` : 'Nothing to refill yet'}
            {monthly > 0 && ` · about UGX ${fmt(monthly)} a month as planned`}
          </p>
        </div>
        <div className="item-buttons">
          <Link to="/shopping" className="budget-btn budget-btn--sm shopping-open">
            <ShoppingBasket size={15} /> Shopping list{due > 0 && ` (${due})`}
          </Link>
          <button type="button" className="budget-btn budget-btn--ghost budget-btn--sm" onClick={onAdd}>
            <Plus size={15} /> Add item
          </button>
        </div>
      </div>
      <div className="budget-lines">
        {shown.map((row) => (
          <ItemRow key={row.item.id} row={row} planning={planning} today={today} onOpen={onOpen} />
        ))}
        {rows.length > SHOWN && (
          <button type="button" className="item-more" onClick={() => setAll((v) => !v)}>
            {all ? 'Show fewer' : `Show all ${rows.length} items`}
          </button>
        )}
      </div>
    </section>
  )
}
