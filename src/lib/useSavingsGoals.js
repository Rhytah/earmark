import { useCallback, useEffect, useState } from 'react'
import { useSpace } from '../context/useSpace'
import { listSavingsGoals } from './savingsGoals'

/** Savings goals in the current space with their contributions, kept fresh. */
export function useSavingsGoals() {
  const { activeSpaceId } = useSpace()
  const [state, setState] = useState({ goals: [], loading: true, error: '' })

  const load = useCallback(
    () =>
      listSavingsGoals(activeSpaceId)
        .then((goals) => ({ goals, loading: false, error: '' }))
        .catch((err) => ({ goals: [], loading: false, error: err.message })),
    [activeSpaceId],
  )

  useEffect(() => {
    let live = true
    const run = () => void load().then((next) => live && setState(next))
    run()
    window.addEventListener('earmark:goals-changed', run)
    return () => {
      live = false
      window.removeEventListener('earmark:goals-changed', run)
    }
  }, [load])

  return state
}
