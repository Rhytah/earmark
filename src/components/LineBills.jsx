import { Link } from 'react-router-dom'
import { Check, Clock } from 'lucide-react'
import { fmt } from '../lib/constants'
import { shortDate } from '../lib/budgetItemText'
import { useBillPayment } from '../lib/useBillPayment'

const SHOWN = 3

/** Paid / to pay / when it's next due, for one bill in the period being viewed. */
function billStatus({ paid, unpaid, next }) {
  if (unpaid.length) {
    const [first] = unpaid
    const more = unpaid.length > 1 ? ` · ${unpaid.length} to pay` : ''
    return { tone: first.overdue ? 'late' : 'due', text: `${first.overdue ? 'was due' : 'due'} ${shortDate(first.due)}${more}` }
  }
  if (paid.length) return { tone: 'paid', text: `paid ${shortDate(paid[paid.length - 1].date)}${next ? ` · next ${shortDate(next)}` : ''}` }
  return { tone: '', text: next ? `next ${shortDate(next)}` : '' }
}

function BillText({ state }) {
  const { tone, text } = billStatus(state)
  const { bill, paid, unpaid } = state
  const amount = !unpaid.length && paid.length ? paid.reduce((s, p) => s + p.amount, 0) : bill.amount
  return (
    <span className={`line-bill${tone ? ` is-${tone}` : ''}`}>
      {tone === 'paid' ? <Check size={13} aria-hidden /> : <Clock size={13} aria-hidden />}
      <span className="line-bill-name">{bill.name}</span>
      <span>UGX {fmt(amount)}</span>
      <span className="line-bill-when">{text}</span>
    </span>
  )
}

/** The bills under a budget line on the Budget page. Plain text: the whole line is one button. */
export function LineBillsSummary({ row, left }) {
  const { bills, toPay, short, lumpy } = row
  const free = left - toPay
  return (
    <span className="line-bills">
      {bills.slice(0, SHOWN).map((s) => (
        <BillText key={s.bill.id} state={s} />
      ))}
      {bills.length > SHOWN && <span className="item-note">and {bills.length - SHOWN} more</span>}
      {toPay > 0 && (
        <span className="line-bills-total">
          UGX {fmt(toPay)} still to pay
          {free >= 0 ? (
            <b className="budget-left">UGX {fmt(free)} free after bills</b>
          ) : (
            // Rent seen in a week, or a yearly bill in a month: bigger than the view, not a shortfall.
            !lumpy && <b className="budget-over">UGX {fmt(-free)} short</b>
          )}
        </span>
      )}
      {short > 0 && <span className="item-note is-warn">Bills are UGX {fmt(short)} a month more than this line. Tap to raise it.</span>}
    </span>
  )
}

/** The same bills inside the line's edit sheet, where they can be marked paid. */
export function LineBillsEditor({ row }) {
  const { pay, busy } = useBillPayment()

  return (
    <div className="budget-field">
      <span>Bills in this line</span>
      <div className="line-bills line-bills--sheet">
        {row.bills.map((s) => (
          <div key={s.bill.id}>
            <BillText state={s} />
            {/* Paying logs the bill's next due date, so only offer it when that's the one still to pay. */}
            {s.unpaid[0]?.due === s.bill.next_due && (
              <button type="button" disabled={busy} onClick={() => void pay(s.bill)} aria-label={`Mark ${s.bill.name} paid`}>
                Paid
              </button>
            )}
          </div>
        ))}
      </div>
      <Link to="/bills" className="inline-link">Change bills</Link>
    </div>
  )
}
