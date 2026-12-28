import { useState } from 'react'
import { useToast } from '../context/toastContext'
import { useAuth } from '../context/useAuth'
import { confirmAction } from './confirm'
import { fmt } from './constants'
import { logRecurring, undoRecurring } from './recurring'
import { paidOn } from './recurringSchedule'
import { repeatText } from './repeats'
import { checkRepeat } from './useRecordedEntries'

/**
 * Marking a bill paid logs it as an expense in its budget line (or income, for money in),
 * the same way logging a habit does. The message has Undo, which takes the entry back out.
 */
export function useBillPayment() {
  const toast = useToast()
  const { user } = useAuth()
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
      const repeat = await checkRepeat(
        {
          date: paidOn(item),
          amounts: [Number(amount ?? item.amount) || 0],
          text: item.name,
          category: item.category,
          direction: item.kind === 'income' ? 'in' : 'out',
          // The payment before this one has the same name and amount too.
          within: item.frequency === 'weekly' ? 0 : 10,
        },
        { userId: user?.id, spaceId: item.shared_profile_id ?? null },
      )
      if (
        repeat &&
        !(await confirmAction({
          title: `Is ${item.name} already added?`,
          message: `${repeatText(repeat)} Marking it paid logs it again. If it's the same payment, cancel and skip this one on the Bills page.`,
          confirmLabel: 'Log it again',
        }))
      )
        return false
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
