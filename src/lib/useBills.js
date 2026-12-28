import { useEffect, useState } from 'react'
import { useSpace } from '../context/useSpace'
import { listRecurring } from './recurring'

/** Recurring bills and income in the active space, kept up to date. bills is null until loaded. */
export function useBills() {
  const { activeSpaceId } = useSpace()
  const [state, setState] = useState({ spaceId: undefined, bills: null, error: '' })

  useEffect(() => {
    let live = true
    const load = () =>
      listRecurring(activeSpaceId)
        .then((bills) => live && setState({ spaceId: activeSpaceId, bills, error: '' }))
        .catch((err) => live && setState({ spaceId: activeSpaceId, bills: null, error: err.message }))
    void load()
    window.addEventListener('earmark:recurring-changed', load)
    return () => {
      live = false
      window.removeEventListener('earmark:recurring-changed', load)
    }
  }, [activeSpaceId])

  // Never show one space's bills while another's load.
  return state.spaceId === activeSpaceId ? state : { bills: null, error: '' }
}
