import { useState } from 'react'
import { format, parseISO } from 'date-fns'
import { Repeat } from 'lucide-react'
import { useToast } from '../context/toastContext'
import { fmt } from '../lib/constants'
import { FREQUENCIES, dueLabel, logRecurring, skipRecurring } from '../lib/recurring'
import { Btn } from './UI'

/** One recurring item with Paid / Skip. days: from groupBills (null for paused items). */
export default function BillRow({ item, actions = null }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [amount, setAmount] = useState(null) // editing this time's amount

  const run = async (fn, message) => {
    setBusy(true)
    try {
      await fn()
      toast(message)
      setAmount(null)
    } catch (err) {
      toast({ tone: 'error', message: err.message })
    } finally {
      setBusy(false)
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
              <Btn size="sm" disabled={busy || !(Number(amount) > 0)} onClick={() => void run(() => logRecurring(item, Number(amount)), `Logged ${item.name}`)}>
                Save
              </Btn>
            </>
          ) : (
            <>
              <Btn size="sm" disabled={busy} onClick={() => void run(() => logRecurring(item), `Logged ${item.name} · UGX ${fmt(item.amount)}`)}>
                {income ? 'Received' : 'Paid'}
              </Btn>
              <button type="button" className="inline-link" onClick={() => setAmount(String(item.amount))} disabled={busy}>
                Different amount
              </button>
              <button type="button" className="inline-link" onClick={() => void run(() => skipRecurring(item), `Skipped ${item.name} this time`)} disabled={busy}>
                Skip
              </button>
            </>
          )}
        </div>
      )}
      {actions && <div className="bill-row-tools">{actions}</div>}
    </div>
  )
}
