import { useState, useEffect, useCallback, useContext } from 'react'
import { supabase } from './supabase'
import { receiptPathsInUse } from './expenseReceipts'
import { getCurrentMonth } from './constants'
import { useSpace } from '../context/useSpace'
import { AuthContext } from '../context/authContext'
import { forgetShared, sharedQuery } from './queryShare'
import { enqueueOffline, isNetworkError, isOfflineId, pendingRows, removePending, updatePending } from './offlineQueue'

/**
 * Which expense / income rows a hook reads, and where new rows go.
 *   default: the active space: personal rows (not shared), or one shared profile's rows.
 *   { space: 'mine' }: every row you logged yourself, whatever space it's in
 *                      (your spending personality and badges).
 */
function useScope(options) {
  const { activeSpaceId } = useSpace()
  const userId = useContext(AuthContext)?.user?.id ?? null
  const mineUserId = options?.space === 'mine' ? userId : null
  return { spaceId: mineUserId ? null : activeSpaceId, mineUserId }
}

function applyScope(query, spaceId, mineUserId) {
  if (mineUserId) return query.eq('user_id', mineUserId)
  return spaceId ? query.eq('shared_profile_id', spaceId) : query.is('shared_profile_id', null)
}

/** Saved rows plus ones queued offline, newest date first. */
function withPending(saved, table, scope) {
  const pending = pendingRows(table, scope)
  return pending.length ? [...pending, ...saved].sort((a, b) => b.date.localeCompare(a.date)) : saved
}

/** Re-read when the offline queue changes (something queued or synced). */
function useOfflineQueueRefresh(refresh) {
  useEffect(() => {
    const on = () => void refresh()
    window.addEventListener('earmark:offline-queue', on)
    return () => window.removeEventListener('earmark:offline-queue', on)
  }, [refresh])
}

/** New rows go to the active space unless the caller chose one (shared_profile_id key present). */
function inSpace(row, spaceId) {
  return Object.prototype.hasOwnProperty.call(row, 'shared_profile_id') ? row : { ...row, shared_profile_id: spaceId }
}

function getMonthRange(month) {
  const [year, monthNum] = month.split('-').map(Number)
  const mm = String(monthNum).padStart(2, '0')
  const lastDay = new Date(year, monthNum, 0).getDate()
  return {
    start: `${year}-${mm}-01`,
    end: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`,
  }
}

export function useExpenses(month = getCurrentMonth()) {
  const [expenses, setExpenses] = useState([])
  const [loading, setLoading] = useState(true)
  const { spaceId } = useScope()

  const fetch = useCallback(async () => {
    setLoading(true)
    const { start, end } = getMonthRange(month)
    const { data, error } = await sharedQuery('expenses', `${spaceId}|${start}|${end}`, () =>
      applyScope(supabase.from('expenses').select('*'), spaceId, null)
        .gte('date', start)
        .lte('date', end)
        .order('date', { ascending: false }),
    )
    if (error) console.error('[supabase expenses]', error.message, error)
    // Offline: keep what's on screen (plus anything queued) instead of emptying the list.
    if (error && isNetworkError(error)) {
      setExpenses((prev) => withPending(prev.filter((e) => !e._pending), 'expenses', { spaceId, start, end }))
    } else {
      setExpenses(withPending(data || [], 'expenses', { spaceId, start, end }))
    }
    setLoading(false)
  }, [month, spaceId])

  useOfflineQueueRefresh(fetch)

  useEffect(() => {
    void Promise.resolve().then(() => fetch())
  }, [fetch])

  useEffect(() => {
    const onSync = () => void fetch()
    window.addEventListener('earmark:expenses-synced', onSync)
    return () => window.removeEventListener('earmark:expenses-synced', onSync)
  }, [fetch])

  const addExpense = async (expense) => {
    const row = inSpace(expense, spaceId)
    forgetShared('expenses')
    const { data, error } = await supabase.from('expenses').insert([row]).select()
    if (error && isNetworkError(error)) {
      // No connection: keep it on this device and send it later.
      return { data: enqueueOffline('expenses', row), error: null, offline: true }
    }
    // Saved into another space (the form's "Save to"): it doesn't belong in this list.
    if (!error && (row.shared_profile_id ?? null) === spaceId) setExpenses((prev) => [data[0], ...prev])
    return { data: data?.[0] ?? null, error }
  }

  const addExpensesBulk = async (rows) => {
    if (!rows?.length) return { data: [], error: null }
    const scoped = rows.map((r) => inSpace(r, spaceId))
    forgetShared('expenses')
    const { data, error } = await supabase.from('expenses').insert(scoped).select()
    if (error && isNetworkError(error)) {
      return { data: scoped.map((r) => enqueueOffline('expenses', r)), error: null, offline: true }
    }
    if (!error) await fetch()
    return { data, error }
  }

  const updateExpense = async (id, patch) => {
    if (isOfflineId(id)) {
      updatePending(id, patch)
      return { data: { ...expenses.find((e) => e.id === id), ...patch }, error: null }
    }
    forgetShared('expenses')
    const { data, error } = await supabase.from('expenses').update(patch).eq('id', id).select().single()
    if (!error) {
      setExpenses((prev) =>
        (data.shared_profile_id ?? null) === spaceId ? prev.map((e) => (e.id === id ? data : e)) : prev.filter((e) => e.id !== id),
      )
    }
    return { data, error }
  }

  const deleteExpense = async (id) => {
    if (isOfflineId(id)) {
      removePending(id)
      return { error: null }
    }
    forgetShared('expenses')
    const { data, error } = await supabase.from('expenses').delete().eq('id', id).select('receipt_path')
    if (!error) {
      setExpenses(prev => prev.filter(e => e.id !== id))
      const deleted = (data || []).map((r) => r.receipt_path).filter(Boolean)
      const inUse = await receiptPathsInUse(deleted)
      const receiptPaths = deleted.filter((p) => !inUse.has(p))
      if (receiptPaths.length) {
        const { error: fileErr } = await supabase.storage.from('expense-receipts').remove(receiptPaths)
        if (fileErr) console.error('[supabase receipt cleanup]', fileErr.message, fileErr)
      }
    }
    return { error }
  }

  return { expenses, loading, addExpense, addExpensesBulk, updateExpense, deleteExpense, refetch: fetch }
}

export function useTrackerLogs(trackerId, month = getCurrentMonth()) {
  const [logs, setLogs] = useState([])
  const [loading, setLoading] = useState(true)

  const fetch = useCallback(async () => {
    if (!trackerId) {
      setLogs([])
      setLoading(false)
      return
    }
    setLoading(true)
    const { data, error } = await supabase
      .from('gym_sessions')
      .select('*')
      .eq('month', month)
      .eq('tracker_id', trackerId)
      .order('date', { ascending: false })
    if (error) console.error('[supabase tracker logs]', error.message, error)
    setLogs(data || [])
    setLoading(false)
  }, [trackerId, month])

  useEffect(() => {
    void Promise.resolve().then(() => fetch())
  }, [fetch])

  const logEntry = async (date) => {
    const logMonth = date.slice(0, 7)
    const { data, error } = await supabase
      .from('gym_sessions')
      .insert([{ date, month: logMonth, tracker_id: trackerId }])
      .select()
    if (!error) setLogs((prev) => [data[0], ...prev])
    if (error?.code === '23505') {
      return { data, error: { ...error, message: 'Already logged for this day.' } }
    }
    return { data, error }
  }

  const removeLog = async (id) => {
    const { error } = await supabase.from('gym_sessions').delete().eq('id', id)
    if (!error) setLogs((prev) => prev.filter((s) => s.id !== id))
    return { error }
  }

  return { logs, loading, logEntry, removeLog, refetch: fetch }
}

/** @deprecated Use useTrackerLogs */
export function useGymSessions(month = getCurrentMonth()) {
  return useTrackerLogs('gym', month)
}

export function useTrackerLogsBatch(month = getCurrentMonth(), trackerIds = []) {
  const [logsByTracker, setLogsByTracker] = useState({})
  const [loading, setLoading] = useState(true)
  const idKey = trackerIds.join(',')

  const fetch = useCallback(async () => {
    // Depend on the joined key, not the array, so a new array with the same ids doesn't refetch.
    const trackerIds = idKey ? idKey.split(',') : []
    if (!trackerIds.length) {
      setLogsByTracker({})
      setLoading(false)
      return
    }
    setLoading(true)
    const { data, error } = await supabase
      .from('gym_sessions')
      .select('*')
      .eq('month', month)
      .in('tracker_id', trackerIds)
      .order('date', { ascending: false })
    if (error) console.error('[supabase tracker logs batch]', error.message, error)

    const grouped = Object.fromEntries(trackerIds.map((id) => [id, []]))
    for (const row of data || []) {
      if (grouped[row.tracker_id]) grouped[row.tracker_id].push(row)
    }
    setLogsByTracker(grouped)
    setLoading(false)
  }, [month, idKey])

  useEffect(() => {
    void Promise.resolve().then(() => fetch())
  }, [fetch])

  return { logsByTracker, loading, refetch: fetch }
}

const HISTORY_PAGE = 1000

export function useExpensesHistory(monthsBack = 6, endMonth = getCurrentMonth(), options = undefined) {
  const [expenses, setExpenses] = useState([])
  const [loading, setLoading] = useState(true)
  const { spaceId, mineUserId } = useScope(options)

  const fetch = useCallback(async () => {
    setLoading(true)
    const [endYear, endMonthNum] = endMonth.split('-').map(Number)
    const startDate = new Date(endYear, endMonthNum - monthsBack, 1)
    // Local date, not toISOString(): in Kampala that gives the last day of the month before.
    const start = `${startDate.getFullYear()}-${String(startDate.getMonth() + 1).padStart(2, '0')}-01`
    const { end } = getMonthRange(endMonth)

    // The API returns at most 1,000 rows a time; without paging the newest ones would be missing.
    const rows = []
    for (;;) {
      const { data, error } = await applyScope(supabase.from('expenses').select('*'), spaceId, mineUserId)
        .gte('date', start)
        .lte('date', end)
        .order('date', { ascending: true })
        .order('id', { ascending: true })
        .range(rows.length, rows.length + HISTORY_PAGE - 1)
      if (error) console.error('[supabase expenses history]', error.message, error)
      rows.push(...(data || []))
      if (error || data.length < HISTORY_PAGE) break
    }
    setExpenses(rows)
    setLoading(false)
  }, [monthsBack, endMonth, spaceId, mineUserId])

  useEffect(() => {
    void Promise.resolve().then(() => fetch())
  }, [fetch])

  useEffect(() => {
    const onSync = () => void fetch()
    window.addEventListener('earmark:expenses-synced', onSync)
    return () => window.removeEventListener('earmark:expenses-synced', onSync)
  }, [fetch])

  return { expenses, loading, refetch: fetch }
}

export function useExpensesRange(startDate = null, endDate = null) {
  const [expenses, setExpenses] = useState([])
  const [loading, setLoading] = useState(true)
  const { spaceId } = useScope()

  const fetch = useCallback(async () => {
    setLoading(true)
    let query = applyScope(supabase.from('expenses').select('*'), spaceId, null)
    if (startDate) query = query.gte('date', startDate)
    if (endDate) query = query.lte('date', endDate)
    const { data, error } = await query.order('date', { ascending: true })
    if (error) console.error('[supabase expenses range]', error.message, error)
    setExpenses(data || [])
    setLoading(false)
  }, [startDate, endDate, spaceId])

  useEffect(() => {
    void Promise.resolve().then(() => fetch())
  }, [fetch])

  useEffect(() => {
    const onSync = () => void fetch()
    window.addEventListener('earmark:expenses-synced', onSync)
    return () => window.removeEventListener('earmark:expenses-synced', onSync)
  }, [fetch])

  return { expenses, loading, refetch: fetch }
}

function dispatchIncomeChanged() {
  window.dispatchEvent(new CustomEvent('earmark:income-changed'))
}

export function useIncome(month = getCurrentMonth()) {
  const [entries, setEntries] = useState([])
  const [loading, setLoading] = useState(true)
  const { spaceId } = useScope()

  const fetch = useCallback(async () => {
    setLoading(true)
    const { start, end } = getMonthRange(month)
    const { data, error } = await sharedQuery('income_entries', `${spaceId}|${start}|${end}`, () =>
      applyScope(supabase.from('income_entries').select('*'), spaceId, null)
        .gte('date', start)
        .lte('date', end)
        .order('date', { ascending: false }),
    )
    if (error) console.error('[supabase income_entries]', error.message, error)
    if (error && isNetworkError(error)) {
      setEntries((prev) => withPending(prev.filter((e) => !e._pending), 'income_entries', { spaceId, start, end }))
    } else {
      setEntries(withPending(data || [], 'income_entries', { spaceId, start, end }))
    }
    setLoading(false)
  }, [month, spaceId])

  useOfflineQueueRefresh(fetch)

  useEffect(() => {
    void Promise.resolve().then(() => fetch())
  }, [fetch])

  useEffect(() => {
    const onChange = () => void fetch()
    window.addEventListener('earmark:income-changed', onChange)
    return () => window.removeEventListener('earmark:income-changed', onChange)
  }, [fetch])

  const addIncome = async (entry) => {
    const row = inSpace(entry, spaceId)
    forgetShared('income_entries')
    const { data, error } = await supabase.from('income_entries').insert([row]).select()
    if (error && isNetworkError(error)) {
      return { data: enqueueOffline('income_entries', row), error: null, offline: true }
    }
    if (!error) {
      if ((row.shared_profile_id ?? null) === spaceId) setEntries((prev) => [data[0], ...prev])
      dispatchIncomeChanged()
    }
    return { data: data?.[0] ?? null, error }
  }

  const updateIncome = async (id, patch) => {
    if (isOfflineId(id)) {
      updatePending(id, patch)
      return { data: null, error: null }
    }
    forgetShared('income_entries')
    const { data, error } = await supabase.from('income_entries').update(patch).eq('id', id).select().single()
    if (!error) {
      // Reload: the date may have moved the entry to another month.
      await fetch()
      dispatchIncomeChanged()
    }
    return { data, error }
  }

  const deleteIncome = async (id) => {
    if (isOfflineId(id)) {
      removePending(id)
      return { error: null }
    }
    forgetShared('income_entries')
    const { error } = await supabase.from('income_entries').delete().eq('id', id)
    if (!error) {
      setEntries((prev) => prev.filter((row) => row.id !== id))
      dispatchIncomeChanged()
    }
    return { error }
  }

  return { entries, loading, addIncome, updateIncome, deleteIncome, refetch: fetch }
}

export function useIncomeRange(startDate = null, endDate = null) {
  const [entries, setEntries] = useState([])
  const [loading, setLoading] = useState(true)
  const { spaceId } = useScope()

  const fetch = useCallback(async () => {
    setLoading(true)
    let query = applyScope(supabase.from('income_entries').select('*'), spaceId, null)
    if (startDate) query = query.gte('date', startDate)
    if (endDate) query = query.lte('date', endDate)
    const { data, error } = await query.order('date', { ascending: true })
    if (error) console.error('[supabase income_entries range]', error.message, error)
    setEntries(data || [])
    setLoading(false)
  }, [startDate, endDate, spaceId])

  useEffect(() => {
    void Promise.resolve().then(() => fetch())
  }, [fetch])

  useEffect(() => {
    const onChange = () => void fetch()
    window.addEventListener('earmark:income-changed', onChange)
    return () => window.removeEventListener('earmark:income-changed', onChange)
  }, [fetch])

  return { entries, loading, refetch: fetch }
}

export function useSavingsSnapshot() {
  const [snapshots, setSnapshots] = useState([])
  const [loading, setLoading] = useState(true)

  const fetch = useCallback(async () => {
    setLoading(true)
    const { data, error } = await supabase
      .from('savings_snapshots')
      .select('*')
      .order('month', { ascending: true })
    if (error) console.error('[supabase savings_snapshots]', error.message, error)
    setSnapshots(data || [])
    setLoading(false)
  }, [])

  useEffect(() => {
    void Promise.resolve().then(() => fetch())
  }, [fetch])

  const upsertSnapshot = async (snapshot) => {
    const { data, error } = await supabase
      .from('savings_snapshots')
      .upsert([snapshot], { onConflict: 'user_id,month' })
      .select()
    if (!error) fetch()
    return { data, error }
  }

  return { snapshots, loading, upsertSnapshot, refetch: fetch }
}

export function useInvestments(month = getCurrentMonth()) {
  const [transactions, setTransactions] = useState([])
  const [loading, setLoading] = useState(true)

  const fetch = useCallback(async () => {
    setLoading(true)
    const [year, monthNum] = month.split('-').map(Number)
    const mm = String(monthNum).padStart(2, '0')
    const endDay = new Date(year, monthNum, 0).getDate()
    const start = `${year}-${mm}-01`
    const end = `${year}-${mm}-${String(endDay).padStart(2, '0')}`

    const { data, error } = await sharedQuery('investment_transactions', `${start}|${end}`, () =>
      supabase
        .from('investment_transactions')
        .select('*')
        .gte('date', start)
        .lte('date', end)
        .order('date', { ascending: false }),
    )
    if (error) console.error('[supabase investment_transactions]', error.message, error)
    setTransactions(data || [])
    setLoading(false)
  }, [month])

  useEffect(() => {
    void Promise.resolve().then(() => fetch())
    // Saved from elsewhere (an SMS, the expense form's "save to Investments").
    const reload = () => void fetch()
    window.addEventListener('earmark:investments-changed', reload)
    return () => window.removeEventListener('earmark:investments-changed', reload)
  }, [fetch])

  const addTransactionsBulk = async (rows) => {
    if (!rows?.length) return { data: [], error: null }
    // Atomic import; statement lines already imported are skipped, not duplicated.
    const { data, error } = await supabase.rpc('import_investment_transactions', { p_rows: rows })
    if (!error) await fetch()
    return { data, error }
  }

  const deleteTransaction = async (id) => {
    forgetShared('investment_transactions')
    const { error } = await supabase.from('investment_transactions').delete().eq('id', id)
    if (!error) setTransactions((prev) => prev.filter((x) => x.id !== id))
    return { error }
  }

  return { transactions, loading, addTransactionsBulk, deleteTransaction, refetch: fetch }
}

export function useInvestmentsRange(startDate = null, endDate = null) {
  const [transactions, setTransactions] = useState([])
  const [loading, setLoading] = useState(true)

  const fetch = useCallback(async () => {
    setLoading(true)
    let query = supabase.from('investment_transactions').select('*')
    if (startDate) query = query.gte('date', startDate)
    if (endDate) query = query.lte('date', endDate)
    const { data, error } = await query.order('date', { ascending: false })
    if (error) console.error('[supabase investment_transactions range]', error.message, error)
    setTransactions(data || [])
    setLoading(false)
  }, [startDate, endDate])

  useEffect(() => {
    void Promise.resolve().then(() => fetch())
    // Saved from elsewhere (an SMS, the expense form's "save to Investments").
    const reload = () => void fetch()
    window.addEventListener('earmark:investments-changed', reload)
    return () => window.removeEventListener('earmark:investments-changed', reload)
  }, [fetch])

  const addTransactionsBulk = async (rows) => {
    if (!rows?.length) return { data: [], error: null }
    // Atomic import; statement lines already imported are skipped, not duplicated.
    const { data, error } = await supabase.rpc('import_investment_transactions', { p_rows: rows })
    if (!error) await fetch()
    return { data, error }
  }

  const deleteTransaction = async (id) => {
    forgetShared('investment_transactions')
    const { error } = await supabase.from('investment_transactions').delete().eq('id', id)
    if (!error) setTransactions((prev) => prev.filter((x) => x.id !== id))
    return { error }
  }

  return { transactions, loading, addTransactionsBulk, deleteTransaction, refetch: fetch }
}

export function useInsurancePolicies() {
  const [policies, setPolicies] = useState([])
  const [loading, setLoading] = useState(true)

  const fetch = useCallback(async () => {
    setLoading(true)
    const { data, error } = await supabase
      .from('insurance_policies')
      .select('*, insurance_bonuses!insurance_bonuses_policy_owner_fkey(*), insurance_documents!insurance_documents_policy_owner_fkey(*)')
      .order('created_at', { ascending: false })
    if (error) console.error('[supabase insurance_policies]', error.message, error)
    setPolicies(data || [])
    setLoading(false)
  }, [])

  useEffect(() => {
    void Promise.resolve().then(() => fetch())
  }, [fetch])

  return { policies, loading, refetch: fetch }
}
