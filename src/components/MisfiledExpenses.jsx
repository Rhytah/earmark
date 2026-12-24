import { useEffect, useMemo, useState } from 'react'
import { Wand2 } from 'lucide-react'
import { useAuth } from '../context/useAuth'
import { usePersonalSettings } from '../context/usePersonalSettings'
import { useToast } from '../context/toastContext'
import { fmt } from '../lib/constants'
import { findInvestmentTwin, suggestInvestment } from '../lib/entryRouter'
import { moveExpense, recentOwnExpenses } from '../lib/entryMoves'
import { Btn, Card } from './UI'
import { confirmAction } from '../lib/confirm'
import { hasFlag, setFlag } from '../lib/userFlags'

const DISMISSED_KEY = 'earmark:misfiled-dismissed'
const PREVIEW = 4

// Device-only list from before; new dismissals also go to the account (userFlags).
function readDismissed() {
  try {
    return new Set(JSON.parse(localStorage.getItem(DISMISSED_KEY) || '[]'))
  } catch {
    return new Set()
  }
}

/**
 * Investments page: your expenses from the last year that look like investments.
 * Each one can be moved here, deleted when it repeats an entry already on this page,
 * or left alone ("It's spending").
 */
export default function MisfiledExpenses({ investmentTxs }) {
  const { user } = useAuth()
  const { settings } = usePersonalSettings()
  const toast = useToast()
  const [expenses, setExpenses] = useState(null)
  const [dismissed, setDismissed] = useState(readDismissed)
  const [busyId, setBusyId] = useState(null)
  const [showAll, setShowAll] = useState(false)

  useEffect(() => {
    if (!user?.id) return undefined
    let live = true
    const load = () =>
      recentOwnExpenses(user.id)
        .then((rows) => live && setExpenses(rows))
        .catch(() => live && setExpenses([]))
    void load()
    window.addEventListener('earmark:expenses-synced', load)
    return () => {
      live = false
      window.removeEventListener('earmark:expenses-synced', load)
    }
  }, [user?.id])

  const found = useMemo(() => {
    if (!expenses) return []
    return expenses
      .filter((e) => !dismissed.has(e.id) && !hasFlag(`misfiled:${e.id}`))
      .map((e) => {
        const s = suggestInvestment({
          text: `${e.description || ''} ${e.category || ''}`,
          direction: 'out',
          category: e.category,
          investmentsCategory: settings.investments_category,
        })
        if (!s) return null
        return { expense: e, suggestion: s, twin: findInvestmentTwin(e, investmentTxs) }
      })
      .filter(Boolean)
  }, [expenses, dismissed, settings.investments_category, investmentTxs])

  if (!found.length) return null

  const dismiss = (id) => {
    const next = new Set(dismissed)
    next.add(id)
    try {
      localStorage.setItem(DISMISSED_KEY, JSON.stringify([...next].slice(-500)))
    } catch {
      // storage unavailable — the account copy still holds it
    }
    setFlag(`misfiled:${id}`)
    setDismissed(next)
  }

  const fix = async ({ expense, suggestion, twin }) => {
    if (
      expense.receipt_path &&
      !(await confirmAction({
        title: 'This expense has a receipt',
        message: "The receipt photo stays behind on Expenses if you go on — it can't move with it.",
        confirmLabel: 'Continue',
      }))
    )
      return
    setBusyId(expense.id)
    const err = await moveExpense(expense, twin ? 'delete' : 'investment', {
      asset: suggestion.asset || expense.description || expense.category,
      tx_type: suggestion.tx_type,
    })
    setBusyId(null)
    if (err) toast({ tone: 'error', message: err.message })
    else toast(twin ? 'Removed the duplicate expense' : `Moved to Investments · UGX ${fmt(expense.amount)}`)
  }

  const visible = showAll ? found : found.slice(0, PREVIEW)

  return (
    <Card className="misfiled">
      <div className="misfiled-head">
        <Wand2 size={16} aria-hidden style={{ color: 'var(--accent)' }} />
        <strong>
          {found.length} expense{found.length === 1 ? '' : 's'} look{found.length === 1 ? 's' : ''} like investment
          {found.length === 1 ? '' : 's'}
        </strong>
      </div>
      <p className="misfiled-lede">
        Logged as spending, they shrink what you seem to have left and don&apos;t count in your portfolio. Check each one:
      </p>
      <div className="misfiled-list">
        {visible.map((item) => {
          const { expense, suggestion, twin } = item
          return (
            <div key={expense.id} className="misfiled-row">
              <div className="misfiled-main">
                <span className="misfiled-desc">{expense.description || expense.category}</span>
                <span className="misfiled-meta">
                  {expense.date} · {expense.category} · UGX {fmt(expense.amount)}
                </span>
                <span className="misfiled-why">
                  {twin
                    ? `Already on Investments (${twin.asset}, ${twin.date}), so this expense counts it twice.`
                    : suggestion.reason}
                </span>
              </div>
              <div className="misfiled-actions">
                <Btn size="sm" onClick={() => void fix(item)} disabled={busyId === expense.id}>
                  {busyId === expense.id ? 'Saving…' : twin ? 'Delete duplicate' : 'Move here'}
                </Btn>
                <button type="button" className="route-suggestion-keep" onClick={() => dismiss(expense.id)} disabled={busyId === expense.id}>
                  It&apos;s spending
                </button>
              </div>
            </div>
          )
        })}
      </div>
      {found.length > PREVIEW && (
        <button type="button" className="dashboard-show-more" onClick={() => setShowAll((v) => !v)}>
          {showAll ? 'Show fewer' : `Show all ${found.length}`}
        </button>
      )}
    </Card>
  )
}
