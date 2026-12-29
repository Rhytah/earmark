import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { usePersonalSettings } from '../context/usePersonalSettings'
import { useExpensesHistory, useInvestmentsRange } from '../lib/hooks'
import { listSavingsGoals } from '../lib/savingsGoals'
import { buildYearWrapped, wrappedYear } from '../lib/yearWrapped'
import YearWrappedStory from './YearWrappedStory'

const MINE = { space: 'mine' }

/** Your own goals, whichever space is open. Null while loading or if they can't be read. */
function useMyGoals() {
  const [goals, setGoals] = useState(null)
  useEffect(() => {
    let live = true
    const load = () =>
      void listSavingsGoals(null)
        .then((rows) => live && setGoals(rows))
        .catch((err) => console.error('[wrapped goals]', err.message))
    load()
    window.addEventListener('earmark:goals-changed', load)
    return () => {
      live = false
      window.removeEventListener('earmark:goals-changed', load)
    }
  }, [])
  return goals
}

/** Profile's way into the year's story. Shows nothing until there is enough logged to tell one. */
export default function YearWrappedCard() {
  const year = wrappedYear()
  const { settings } = usePersonalSettings()
  const { expenses, loading } = useExpensesHistory(12, `${year}-12`, MINE)
  const { transactions, loading: investmentsLoading } = useInvestmentsRange(`${year}-01-01`, `${year}-12-31`)
  const goals = useMyGoals()
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])

  const ready = !loading && !investmentsLoading && goals != null
  const wrapped = useMemo(
    () => (ready ? buildYearWrapped({ expenses, transactions, goals, settings, year }) : null),
    [ready, expenses, transactions, goals, settings, year],
  )
  if (!wrapped?.hasData) return null

  return (
    <>
      <button type="button" className="wrapped-card" onClick={() => setOpen(true)}>
        <span className="wrapped-card-emoji" aria-hidden>🎁</span>
        <span className="wrapped-card-text">
          <strong>Your {year} Wrapped</strong>
          <span>{wrapped.inProgress ? 'The year so far' : 'The whole year'}, in a few taps</span>
        </span>
        <ArrowRight size={20} aria-hidden />
      </button>
      {open && <YearWrappedStory wrapped={wrapped} budget={settings.budget} onClose={close} />}
    </>
  )
}
