import { ArrowLeftRight, CalendarCheck, TrendingUp, Wallet } from 'lucide-react'
import { fmt } from '../lib/constants'
import { Btn } from './UI'

const ICON = { investment: TrendingUp, income: Wallet, bill: CalendarCheck, transfer: ArrowLeftRight, duplicate: TrendingUp }

/** What the button does, per destination. `editing` = the entry is already saved. */
function actionLabel(s, editing) {
  if (s.emergency) return 'Set it aside'
  if (s.destination === 'investment') return editing ? 'Move to Investments' : 'Save to Investments'
  if (s.destination === 'income') return editing ? 'Move to income' : 'Log as income'
  if (s.destination === 'bill') return `Mark ${s.bill.name} paid`
  if (s.destination === 'transfer') return editing ? 'Delete this expense' : "Don't log it"
  return 'Fix it'
}

function detail(s) {
  if (s.emergency) return `${s.reason}. It comes off Left to spend and counts in this budget line without being an expense.`
  if (s.destination === 'investment') {
    return `${s.reason}. Saving it there counts it in your portfolio instead of your spending.`
  }
  if (s.destination === 'bill') {
    const amount = Number(s.bill.amount) || 0
    return `${s.reason}${amount ? ` (UGX ${fmt(amount)})` : ''}. Marking it paid logs this expense and moves the bill to its next date, so it isn't counted twice.`
  }
  if (s.destination === 'income') return `${s.reason}. Income is tracked on the Income page.`
  return `${s.reason}, so it usually isn't logged.`
}

/**
 * "Did you mean to put this somewhere else?" under a form. The user decides:
 * the main button re-files it, "Keep as expense" hides the hint for this entry.
 */
export default function RouteSuggestion({ suggestion, editing = false, busy = false, onAccept, onDismiss }) {
  if (!suggestion) return null
  const Icon = ICON[suggestion.destination] || TrendingUp
  return (
    <div className="route-suggestion" role="status">
      <Icon size={16} aria-hidden className="route-suggestion-icon" />
      <div className="route-suggestion-body">
        <strong>
          {suggestion.emergency
            ? `Setting money aside in ${suggestion.asset}?`
            : suggestion.destination === 'investment'
            ? `Is this an investment${suggestion.asset ? ` in ${suggestion.asset}` : ''}?`
            : suggestion.destination === 'income'
              ? 'Is this money you received?'
              : suggestion.destination === 'bill'
                ? `Paying your ${suggestion.bill.name} bill?`
                : 'Moving your own money?'}
        </strong>
        <span>{detail(suggestion)}</span>
        <div className="route-suggestion-actions">
          <Btn size="sm" onClick={onAccept} disabled={busy}>
            {busy ? 'Saving…' : actionLabel(suggestion, editing)}
          </Btn>
          <button type="button" className="route-suggestion-keep" onClick={onDismiss} disabled={busy}>
            Keep as expense
          </button>
        </div>
      </div>
    </div>
  )
}
