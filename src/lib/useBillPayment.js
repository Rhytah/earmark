import { useState } from 'react'
import { useToast } from '../context/toastContext'
import { fmt } from './constants'
import { logRecurring, undoRecurring } from './recurring'
import { paidOn } from './recurringSchedule'

/**
 * Marking a bill paid logs it as an expense in its budget line (or income, for money in),
 * the same way logging a habit does. The message has Undo, which takes the entry back out.
 */
export function useBillPayment() {
  const toast = useToast()
  const [busy, setBusy] = useState(false)

  const undo = async (item, entryId) => {
    try {
      await undoRecurring(item, entryId)
      toast(`${item.name} is back to not paid`)
    } catch (err) {
      toast({ tone: 'error', message: err.message })
    }
  }

  /** Resolves to true when it was logged. */
  const pay = async (item, amount = null) => {
    setBusy(true)
    try {
      const entryId = await logRecurring(item, amount, paidOn(item))
      toast({
        message: `Logged ${item.name} in ${item.category} · UGX ${fmt(amount ?? item.amount)}`,
        action: entryId ? { label: 'Undo', onClick: () => undo(item, entryId) } : undefined,
      })
      return true
    } catch (err) {
      toast({ tone: 'error', message: err.message })
      return false
    } finally {
      setBusy(false)
    }
  }

  return { pay, busy }
}
