import { lazy, Suspense, useMemo, useState } from 'react'
import { useAppSettings } from '../context/useAppSettings'
import { useAuth } from '../context/useAuth'
import { useSpace } from '../context/useSpace'
import { fmt, getCurrentMonth } from '../lib/constants'
import { useIncome } from '../lib/hooks'
import { incomeChange } from '../lib/incomePlan'
import { clearFlag, hasFlag, setFlag } from '../lib/userFlags'
import { Btn, Card } from './UI'

const IncomePlanSheet = lazy(() => import('./IncomePlanSheet'))

/**
 * "You logged less (or more) than your plan expects": opens a suggested plan to edit.
 * Only for your own budget this month; it comes back if the logged amount changes again.
 */
export default function IncomeChangeCard() {
  const { settings } = useAppSettings()
  const { user } = useAuth()
  const { activeSpaceId } = useSpace()
  const month = getCurrentMonth()
  const { entries, loading } = useIncome(month)
  const [open, setOpen] = useState(false)
  const [handled, setHandled] = useState(null)

  const change = useMemo(() => incomeChange(settings, entries, { month, currentMonth: month }), [settings, entries, month])
  if (activeSpaceId || loading || !change || !user?.id) return null

  const key = `income-change:${user.id}:${month}:${change.expected}:${change.projected}`
  if (handled === key || hasFlag(key)) return null
  const done = () => {
    setFlag(key)
    setHandled(key)
    setOpen(false)
  }

  const undone = () => {
    clearFlag(key)
    setHandled(null)
  }

  const less = change.diff < 0
  return (
    <>
      <Card className="leftover-card leftover-panel">
        <div className="leftover-teaser">
          <span className="leftover-emoji" aria-hidden>{less ? '📉' : '📈'}</span>
          <div className="leftover-teaser-text">
            <strong>
              UGX {fmt(Math.abs(change.diff))} {less ? 'less' : 'more'} income than planned
            </strong>
            <span>
              This month comes to UGX {fmt(change.projected)}. Your budget was planned on UGX {fmt(change.expected)}.
            </span>
          </div>
        </div>
        <div className="leftover-actions">
          <Btn onClick={() => setOpen(true)}>Adjust my budget</Btn>
          <Btn variant="ghost" onClick={done}>{less ? 'More is coming' : 'Leave it'}</Btn>
        </div>
      </Card>
      {open && (
        <Suspense fallback={null}>
          <IncomePlanSheet change={change} month={month} onClose={() => setOpen(false)} onSaved={done} onUndone={undone} />
        </Suspense>
      )}
    </>
  )
}
