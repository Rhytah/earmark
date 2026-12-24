import { useEffect, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { fmt } from '../lib/constants'
import { useAuth } from '../context/useAuth'
import { useSpace } from '../context/useSpace'
import { useToast } from '../context/toastContext'

/**
 * While a shared profile is open, other members' changes show up straight away
 * (Supabase Realtime; RLS decides who receives what), with a toast for new entries.
 * Deletions aren't streamed (Realtime can't filter them); they show on the next reload.
 */
export default function SharedLiveUpdates() {
  const { activeSpaceId, memberName } = useSpace()
  const { user } = useAuth()
  const toast = useToast()
  // Read the latest values from inside the subscription without resubscribing.
  const latest = useRef({ memberName, toast, userId: user?.id })
  useEffect(() => {
    latest.current = { memberName, toast, userId: user?.id }
  })

  useEffect(() => {
    if (!activeSpaceId) return undefined
    const filter = `shared_profile_id=eq.${activeSpaceId}`
    const fromSomeoneElse = (row) => row?.user_id && row.user_id !== latest.current.userId

    const onExpense = ({ eventType, new: row }) => {
      window.dispatchEvent(new CustomEvent('earmark:expenses-synced'))
      window.dispatchEvent(new CustomEvent('earmark:settlements-changed'))
      if (eventType === 'INSERT' && fromSomeoneElse(row)) {
        const who = latest.current.memberName(row.user_id)
        latest.current.toast({
          tone: 'info',
          message: `${who} added ${row.description || row.category} · UGX ${fmt(row.amount)}`,
        })
      }
    }
    const onIncome = ({ eventType, new: row }) => {
      window.dispatchEvent(new CustomEvent('earmark:income-changed'))
      if (eventType === 'INSERT' && fromSomeoneElse(row)) {
        const who = latest.current.memberName(row.user_id)
        latest.current.toast({ tone: 'info', message: `${who} logged UGX ${fmt(row.amount)} income from ${row.source}` })
      }
    }
    const onSettlement = () => window.dispatchEvent(new CustomEvent('earmark:settlements-changed'))

    const channel = supabase
      .channel(`shared-profile:${activeSpaceId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'expenses', filter }, onExpense)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'expenses', filter }, onExpense)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'income_entries', filter }, onIncome)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'income_entries', filter }, onIncome)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'shared_settlements', filter: `profile_id=eq.${activeSpaceId}` },
        onSettlement,
      )
      .subscribe()

    return () => {
      void supabase.removeChannel(channel)
    }
  }, [activeSpaceId])

  return null
}
