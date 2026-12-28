import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { PiggyBank, ShoppingBasket, X } from 'lucide-react'
import { useAuth } from '../context/useAuth'
import { fmt } from '../lib/constants'
import { categoryEmoji } from '../lib/categoryEmoji'
import { describePlan } from '../lib/budgetItems'
import { refillLink, stateLabel } from '../lib/budgetItemText'
import { identifyInvestmentProvider } from '../lib/investmentsView'
import { loadItemRows } from '../lib/planReminderData'
import { refillsDue } from '../lib/planReminders'
import { lineForGoal, lineForInvestment } from '../lib/setAside'
import { normalizeTrackingReminders, todayDateStr } from '../lib/trackingReminders'
import { hasFlag, setFlag } from '../lib/userFlags'
import { Btn, Card, SectionTitle } from './UI'
import SetAsideSheet from './SetAsideSheet'

const SHOWN = 4

/** Dashboard: items that ran out or soon will. Hidden when there are none. */
export function RefillsDueCard({ budget }) {
  const [rows, setRows] = useState([])
  const [hidden, setHidden] = useState([])

  useEffect(() => {
    let live = true
    const load = () =>
      loadItemRows(budget, todayDateStr())
        .then((r) => live && setRows(r))
        .catch(() => live && setRows([]))
    void load()
    window.addEventListener('earmark:expenses-synced', load)
    return () => {
      live = false
      window.removeEventListener('earmark:expenses-synced', load)
    }
  }, [budget])

  const keyOf = (r) => `refill:${r.item.id}:${r.runsOut}`
  const due = refillsDue(rows).filter((r) => !hidden.includes(keyOf(r)) && !hasFlag(keyOf(r)))
  if (!due.length) return null
  const hide = (r) => {
    setFlag(keyOf(r))
    setHidden((h) => [...h, keyOf(r)])
  }

  return (
    <Card className="due-card">
      <div className="due-head">
        <SectionTitle style={{ marginBottom: 0 }}>
          <ShoppingBasket size={15} aria-hidden /> To refill
        </SectionTitle>
        <Link to="/budget" className="inline-link">All items</Link>
      </div>
      {due.slice(0, SHOWN).map((r) => (
        <div key={r.item.id} className="due-row">
          <span className="due-main">
            <strong>{r.item.name}</strong>
            <small>{stateLabel(r)} · {describePlan(r.item)}</small>
          </span>
          <Link to={refillLink(r.item, r.category)} className="budget-btn budget-btn--sm budget-btn--ghost">Refill</Link>
          <button type="button" className="shared-icon-btn" onClick={() => hide(r)} aria-label={`Hide ${r.item.name} until its next refill`}>
            <X size={15} />
          </button>
        </div>
      ))}
      {due.length > SHOWN && <p className="due-more">{due.length - SHOWN} more on the Budget page</p>}
    </Card>
  )
}

/**
 * Dashboard: savings planned for this month and not set aside yet. Appears once income
 * is logged, or from your chosen day. Hidden for the month when dismissed.
 */
export function SetAsideDueCard({ toGo, month, paid, settings, goals, transactions }) {
  const { user } = useAuth()
  const [sheet, setSheet] = useState(null)
  const [hidden, setHidden] = useState(false)
  const key = `set-aside-due:${user?.id}:${month}`
  const { savings_day: day } = normalizeTrackingReminders(settings.tracking_reminders)

  // Where each line's money goes, so the form opens on the right place.
  const placeFor = useMemo(
    () => (line) => {
      if (line === settings.emergency_category) return 'emergency'
      const goal = goals.find((g) => !g.archived && lineForGoal(g, settings) === line)
      if (goal) return `goal:${goal.id}`
      const tx = transactions.find((t) => identifyInvestmentProvider(t.asset) && lineForInvestment(t, settings) === line)
      return tx ? `asset:${tx.asset}` : 'new'
    },
    [goals, transactions, settings],
  )

  const show = toGo.length > 0 && !hidden && !hasFlag(key) && (paid || new Date().getDate() >= day)
  return (
    <>
      {show && (
        <Card className="due-card">
          <div className="due-head">
            <SectionTitle style={{ marginBottom: 0 }}>
              <PiggyBank size={15} aria-hidden /> To set aside this month
            </SectionTitle>
            <button
              type="button"
              className="shared-icon-btn"
              onClick={() => {
                setFlag(key)
                setHidden(true)
              }}
              aria-label="Hide for this month"
            >
              <X size={15} />
            </button>
          </div>
          {toGo.map((r) => (
            <div key={r.category} className="due-row">
              <span aria-hidden>{categoryEmoji(r.category)}</span>
              <span className="due-main">
                <strong>{r.category}</strong>
                <small>UGX {fmt(r.left)} to go{r.done > 0 ? ` of UGX ${fmt(r.planned)}` : ''}</small>
              </span>
              <Btn size="sm" onClick={() => setSheet({ to: placeFor(r.category), amount: r.left })}>Set aside</Btn>
            </div>
          ))}
        </Card>
      )}
      {sheet && <SetAsideSheet to={sheet.to} amount={sheet.amount} onClose={() => setSheet(null)} />}
    </>
  )
}
