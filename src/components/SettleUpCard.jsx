import { useCallback, useEffect, useMemo, useState } from 'react'
import { HandCoins, Trash2 } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { useAuth } from '../context/useAuth'
import { useToast } from '../context/toastContext'
import { fmt } from '../lib/constants'
import { deleteSettlement, getBalances, getPeople, listSettlements, memberLabel, recordSettlement } from '../lib/sharedProfiles'
import { settlePlan } from '../lib/settleUp'
import { Btn, Card, SectionTitle, Spinner } from './UI'
import { confirmAction } from '../lib/confirm'

/** Who owes whom in a shared profile, and recording payments between members. */
export default function SettleUpCard({ profile, compact = false }) {
  const { user } = useAuth()
  const toast = useToast()
  const [balances, setBalances] = useState(null)
  const [people, setPeople] = useState([])
  const [payments, setPayments] = useState([])
  const [recording, setRecording] = useState(null) // { from, to, amount, note }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const [b, p] = await Promise.all([getBalances(profile.id), listSettlements(profile.id, compact ? 3 : 10)])
      const ids = [...new Set([...b.map((r) => r.user_id), ...p.flatMap((r) => [r.from_user, r.to_user])])]
      setPeople(await getPeople(profile.id, ids))
      setBalances(b)
      setPayments(p)
    } catch (err) {
      setError(err.message)
      setBalances([])
    }
  }, [profile.id, compact])

  useEffect(() => {
    void Promise.resolve().then(() => load())
    const reload = () => void load()
    window.addEventListener('earmark:settlements-changed', reload)
    window.addEventListener('earmark:expenses-synced', reload)
    return () => {
      window.removeEventListener('earmark:settlements-changed', reload)
      window.removeEventListener('earmark:expenses-synced', reload)
    }
  }, [load])

  const name = useCallback(
    (id) => {
      if (id === user?.id) return 'You'
      const p = people.find((x) => x.user_id === id)
      if (!p) return 'Former member'
      return memberLabel(p) + (p.is_member ? '' : ' (left)')
    },
    [people, user?.id],
  )

  const plan = useMemo(() => settlePlan(balances || []), [balances])
  const members = people.filter((p) => p.is_member)

  const save = async () => {
    const amount = Number(recording.amount)
    if (!amount || amount <= 0) {
      setError('Enter an amount above 0')
      return
    }
    if (recording.from === recording.to) {
      setError('Pick two different people')
      return
    }
    setBusy(true)
    setError('')
    try {
      await recordSettlement(profile.id, { ...recording, amount })
      setRecording(null)
      toast(`Recorded: ${name(recording.from)} paid ${name(recording.to)} UGX ${fmt(amount)}`)
      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const undo = async (payment) => {
    const ok = await confirmAction({
      title: `Remove the payment of UGX ${fmt(payment.amount)}?`,
      message: 'Balances go back to how they were before it.',
      confirmLabel: 'Remove',
      danger: true,
    })
    if (!ok) return
    try {
      await deleteSettlement(payment.id)
      await load()
    } catch (err) {
      setError(err.message)
    }
  }

  const sentence = (p) => {
    const from = name(p.from)
    const to = name(p.to)
    if (p.from === user?.id) return <>You owe <strong>{to}</strong></>
    if (p.to === user?.id) return <><strong>{from}</strong> owes you</>
    return <><strong>{from}</strong> owes <strong>{to}</strong></>
  }

  return (
    <Card style={{ marginBottom: '1rem' }} className="settle-card">
      <SectionTitle>
        <HandCoins size={15} style={{ verticalAlign: '-2px', marginRight: 6 }} />
        Balances{compact ? ` · ${profile.name}` : ''}
      </SectionTitle>
      {balances === null ? (
        <Spinner />
      ) : plan.length === 0 ? (
        <p className="shared-muted" style={{ margin: 0 }}>All settled up. Split expenses will show who owes whom here.</p>
      ) : (
        <ul className="shared-list">
          {plan.map((p) => (
            <li key={`${p.from}-${p.to}`}>
              <span className="shared-list-main">
                <span>{sentence(p)}</span>
                <span className="settle-amount">UGX {fmt(p.amount)}</span>
              </span>
              <Btn size="sm" variant="ghost" onClick={() => setRecording({ from: p.from, to: p.to, amount: String(p.amount), note: '' })}>
                Settle
              </Btn>
            </li>
          ))}
        </ul>
      )}

      {recording ? (
        <div className="settle-form">
          <div className="settle-form-row">
            <select value={recording.from} onChange={(e) => setRecording({ ...recording, from: e.target.value })} aria-label="Who paid">
              {members.map((m) => (
                <option key={m.user_id} value={m.user_id}>{name(m.user_id)}</option>
              ))}
            </select>
            <span>paid</span>
            <select value={recording.to} onChange={(e) => setRecording({ ...recording, to: e.target.value })} aria-label="Who received">
              {members.map((m) => (
                <option key={m.user_id} value={m.user_id}>{name(m.user_id)}</option>
              ))}
            </select>
          </div>
          <input
            type="number"
            min={0}
            value={recording.amount}
            onChange={(e) => setRecording({ ...recording, amount: e.target.value })}
            aria-label="Amount paid (UGX)"
            placeholder="Amount (UGX)"
          />
          <input
            value={recording.note}
            maxLength={300}
            onChange={(e) => setRecording({ ...recording, note: e.target.value })}
            placeholder="Note (optional), e.g. MoMo transfer"
            aria-label="Note"
          />
          <div className="shared-actions">
            <Btn onClick={() => void save()} disabled={busy}>{busy ? 'Saving…' : 'Record payment'}</Btn>
            <Btn variant="ghost" onClick={() => setRecording(null)} disabled={busy}>Cancel</Btn>
          </div>
        </div>
      ) : (
        members.length > 1 && (
          <button
            type="button"
            className="inline-link"
            style={{ marginTop: 10 }}
            onClick={() => {
              const other = members.find((m) => m.user_id !== user?.id)
              setRecording({ from: user?.id, to: other?.user_id, amount: '', note: '' })
            }}
          >
            Record a payment
          </button>
        )
      )}
      {error && <div className="shared-error">{error}</div>}

      {payments.length > 0 && (
        <>
          <div className="shared-field-label" style={{ marginTop: 14 }}>Recent payments</div>
          <ul className="shared-list">
            {payments.map((p) => (
              <li key={p.id}>
                <span className="shared-list-main">
                  <span>
                    {name(p.from_user)} paid {name(p.to_user)} UGX {fmt(p.amount)}
                  </span>
                  <span className="shared-muted">
                    {format(parseISO(p.date), 'MMM d')}
                    {p.note ? ` · ${p.note}` : ''}
                  </span>
                </span>
                {[p.created_by, p.from_user, p.to_user].includes(user?.id) && (
                  <button type="button" className="shared-icon-btn" onClick={() => void undo(p)} aria-label="Remove payment" title="Remove payment">
                    <Trash2 size={15} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  )
}
