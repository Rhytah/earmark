import { useMemo, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { useAuth } from '../context/useAuth'
import { useSpace } from '../context/useSpace'
import { useToast } from '../context/toastContext'
import { categoryEmoji } from '../lib/categoryEmoji'
import { confirmAction } from '../lib/confirm'
import { fmt } from '../lib/constants'
import { deleteInvestmentRows } from '../lib/entryMoves'
import { shortDate } from '../lib/budgetItemText'
import { deleteContribution } from '../lib/savingsGoals'
import { isSavingsCategory } from '../lib/setAside'
import { Btn, Card, SectionTitle } from './UI'

const PREVIEW = 6

/**
 * One list of everything put away or taken back out in a month: the emergency fund,
 * policies and investments, goals, and older savings that were logged as expenses.
 */
export default function SetAsideCard({ moves, expenses, settings, monthLabel, onOpen }) {
  const { user } = useAuth()
  const { memberName, activeSpaceId } = useSpace()
  const toast = useToast()
  const [showAll, setShowAll] = useState(false)

  const rows = useMemo(() => {
    const logged = expenses
      .filter((e) => isSavingsCategory(e.category, settings))
      .map((e) => ({ id: `expense:${e.id}`, kind: 'expense', name: e.description || e.category, line: e.category, date: String(e.date), net: Number(e.amount) || 0 }))
    return [...moves, ...logged].sort((a, b) => b.date.localeCompare(a.date))
  }, [moves, expenses, settings])

  const putIn = rows.reduce((s, r) => s + Math.max(0, r.net), 0)
  const takenOut = rows.reduce((s, r) => s + Math.max(0, -r.net), 0)

  const remove = async (row) => {
    const ok = await confirmAction({
      title: 'Remove this entry?',
      message: `UGX ${fmt(Math.abs(row.net))} ${row.net > 0 ? 'goes back to' : 'comes off'} Left to spend, as if it was never recorded.`,
      confirmLabel: 'Remove',
      danger: true,
    })
    if (!ok) return
    try {
      if (row.kind === 'goal') await deleteContribution(row.record)
      else {
        const failed = await deleteInvestmentRows([row.record.id])
        if (failed) throw new Error(failed.message)
      }
      toast('Removed')
    } catch (err) {
      toast({ tone: 'error', message: err.message })
    }
  }

  return (
    <Card className="aside-card">
      <div className="aside-head">
        <div>
          <SectionTitle>Set aside in {monthLabel}</SectionTitle>
          <strong className="aside-total">UGX {fmt(putIn - takenOut)}</strong>
          {takenOut > 0 && (
            <p className="aside-sub">UGX {fmt(putIn)} put in, UGX {fmt(takenOut)} taken out</p>
          )}
        </div>
        <div className="aside-actions">
          <Btn size="sm" onClick={() => onOpen({})}>Set aside</Btn>
          <Btn size="sm" variant="ghost" onClick={() => onOpen({ out: true })}>Take out</Btn>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="aside-sub">
          Nothing yet. Money you set aside comes off Left to spend once and is never counted as spending.
        </p>
      ) : (
        <ul className="aside-list">
          {(showAll ? rows : rows.slice(0, PREVIEW)).map((r) => (
            <li key={r.id}>
              <span className="aside-emoji" aria-hidden>{categoryEmoji(r.line)}</span>
              <span className="aside-main">
                <strong>{r.name}</strong>
                <small>
                  {[
                    shortDate(r.date),
                    r.name !== r.line && r.line,
                    activeSpaceId && r.record?.user_id && memberName(r.record.user_id),
                    r.kind === 'expense' && 'logged as an expense',
                    r.note,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </span>
              <b className={r.net < 0 ? 'aside-out' : 'aside-in'}>
                {r.net < 0 ? '−' : '+'}UGX {fmt(Math.abs(r.net))}
              </b>
              {r.record && r.record.user_id === user?.id ? (
                <button type="button" className="shared-icon-btn" onClick={() => void remove(r)} aria-label={`Remove ${r.name}, UGX ${fmt(Math.abs(r.net))}`}>
                  <Trash2 size={14} />
                </button>
              ) : (
                <span aria-hidden />
              )}
            </li>
          ))}
        </ul>
      )}
      {rows.length > PREVIEW && (
        <button type="button" className="dashboard-show-more" onClick={() => setShowAll((v) => !v)}>
          {showAll ? 'Show fewer' : `Show all ${rows.length}`}
        </button>
      )}
    </Card>
  )
}
