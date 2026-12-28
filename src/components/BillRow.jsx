import { useState } from 'react'
import { format, parseISO } from 'date-fns'
import { Repeat } from 'lucide-react'
import { useToast } from '../context/toastContext'
import { fmt } from '../lib/constants'
import { FREQUENCIES, dueLabel, skipRecurring } from '../lib/recurring'
import { useBillPayment } from '../lib/useBillPayment'
import { Btn } from './UI'

/** One recurring item with Paid / Skip. days: from groupBills (null for paused items). */
export default function BillRow({ item, actions = null }) {
  const toast = useToast()
  const { pay, busy: paying } = useBillPayment()
  const [skipping, setSkipping] = useState(false)
  const busy = paying || skipping
  const [amount, setAmount] = useState(null) // editing this time's amount

  const payNow = async (value = null) => {
    if (await pay(item, value)) setAmount(null)
  }
  const skip = async () => {
    setSkipping(true)
    try {
      await skipRecurring(item)
      toast(`Skipped ${item.name} this time`)
    } catch (err) {
      toast({ tone: 'error', message: err.message })
    } finally {
      setSkipping(false)
    }
  }

  const income = item.kind === 'income'
  const freq = FREQUENCIES.find((f) => f.value === item.frequency)?.label ?? item.frequency
  const tone = item.days == null ? '' : item.days < 0 ? ' bill-overdue' : item.days <= item.remind_days_before ? ' bill-soon' : ''

  return (
    <div className="bill-row">
      <div className="bill-row-main">
        <div className="bill-row-title">
          {item.name}
          {item.auto_log && <Repeat size={12} aria-label="Logs automatically" />}
        </div>
        <div className="shared-muted">
          {item.category} · {freq}
          {item.days != null && (
            <>
              {' · '}
              <span className={`bill-due${tone}`}>
                {dueLabel(item.days)} ({format(parseISO(item.next_due), 'MMM d')})
              </span>
            </>
          )}
        </div>
      </div>
      <span className="bill-row-amount" style={{ color: income ? 'var(--green)' : undefined }}>
        {income ? '+ ' : ''}UGX {fmt(item.amount)}
      </span>
      {item.days != null && item.days <= item.remind_days_before && (
        <div className="bill-row-actions">
          {amount !== null ? (
            <>
              <input
                type="number"
                min={0}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                aria-label="Amount this time"
                style={{ width: 120 }}
              />
              <Btn size="sm" disabled={busy || !(Number(amount) > 0)} onClick={() => void payNow(Number(amount))}>
                Save
              </Btn>
            </>
          ) : (
            <>
              <Btn size="sm" disabled={busy} onClick={() => void payNow()}>
                {income ? 'Received' : 'Paid'}
              </Btn>
              <button type="button" className="inline-link" onClick={() => setAmount(String(item.amount))} disabled={busy}>
                Different amount
              </button>
              <button type="button" className="inline-link" onClick={() => void skip()} disabled={busy}>
                Skip
              </button>
            </>
          )}
        </div>
      )}
      {/* Not nearly due yet, but you can still pay ahead. */}
      {item.days != null && item.days > item.remind_days_before && (
        <div className="bill-row-actions">
          <button type="button" className="inline-link" onClick={() => void payNow()} disabled={busy}>
            {income ? 'Received early' : 'Paid early'}
          </button>
        </div>
      )}
      {actions && <div className="bill-row-tools">{actions}</div>}
    </div>
  )
}
