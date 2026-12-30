import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, ChevronLeft, ShoppingBasket } from 'lucide-react'
import { useAppSettings } from '../context/useAppSettings'
import { usePersonalSettings } from '../context/usePersonalSettings'
import { useSpace } from '../context/useSpace'
import { useToast } from '../context/toastContext'
import { ITEM_HISTORY_MONTHS, formatQty, normalizeItems, plural, trackBudgetItems } from '../lib/budgetItems'
import { stateLabel } from '../lib/budgetItemText'
import { fmt } from '../lib/constants'
import { HOME_CURRENCY, toStoredAmount } from '../lib/currency'
import { useExpenses, useExpensesHistory } from '../lib/hooks'
import { pendingRows } from '../lib/offlineQueue'
import { findRepeat } from '../lib/repeats'
import { couldRepeat, purchaseText, shoppingList, usualCost } from '../lib/shoppingList'
import { todayDateStr } from '../lib/trackingReminders'
import { useRecordedEntries } from '../lib/useRecordedEntries'
import QuantityFields from '../components/QuantityFields'
import RepeatNote from '../components/RepeatNote'
import { Card, SectionTitle, Spinner } from '../components/UI'

/** What was bought, starting from the plan: save it as it is, or change it first. */
function PurchaseForm({ row, today, method, onSave, onCancel }) {
  const { item, category, line } = row
  const [start] = useState(() => {
    const cost = usualCost(row)
    return { qty: String(item.qty), unit: item.unit, each: cost ? String(Math.round((cost / item.qty) * 100) / 100) : '', amount: cost ? String(cost) : '' }
  })
  const [form, setForm] = useState(start)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const changed = ['qty', 'unit', 'amount'].some((k) => form[k] !== start[k])

  // On a phone the Save button would open below the screen.
  const formRef = useRef(null)
  useEffect(() => {
    formRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [])

  const recorded = useRecordedEntries([today])
  const repeat = useMemo(
    () =>
      findRepeat(
        { date: today, amounts: [Number(form.amount) || 0], text: item.name, category },
        couldRepeat(recorded, normalizeItems(line.items), item),
      ),
    [today, form.amount, item, category, line, recorded],
  )

  const setQuantity = (patch) =>
    setForm((f) => {
      const next = { ...f, ...patch }
      const total = Number(next.qty) * Number(next.each)
      if (!('unit' in patch) && total > 0) next.amount = String(Math.round(total))
      return next
    })

  const submit = async (e) => {
    e.preventDefault()
    if (saving) return
    const amount = Number(form.amount)
    if (!(amount > 0)) return setError('Enter what it cost.')
    setSaving(true)
    setError('')
    const message = await onSave(row, {
      date: today,
      category,
      description: purchaseText(item, form.qty, form.unit),
      ...toStoredAmount(amount, HOME_CURRENCY),
      payment_method: method,
    })
    // Saved: the row moves to "Bought today" and takes this form with it.
    if (message) {
      setError(message)
      setSaving(false)
    }
  }

  return (
    <form ref={formRef} className="shopping-form" onSubmit={submit}>
      <QuantityFields value={form} amount={form.amount} currency={HOME_CURRENCY} onChange={setQuantity} />
      <label className="budget-field">
        <span>Total cost</span>
        <div className="budget-amount-input">
          <em>UGX</em>
          <input
            inputMode="numeric"
            value={form.amount ? fmt(form.amount) : ''}
            // A total typed by hand is what was paid, so the price of one follows from it.
            onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value.replace(/\D/g, ''), each: '' }))}
            placeholder="0"
          />
        </div>
      </label>
      <p className="item-hint">Saves an expense in {category} for today, paid by {method}.</p>
      <RepeatNote entry={repeat} />
      {error && <p className="budget-sheet-error" role="alert">{error}</p>}
      <div className="budget-sheet-actions">
        <button type="button" className="budget-btn budget-btn--ghost" onClick={onCancel}>Cancel</button>
        <button type="submit" className="budget-btn" disabled={saving}>
          {saving ? 'Saving…' : repeat ? 'Save it anyway' : changed || !start.amount ? 'Save' : 'Save as is'}
        </button>
      </div>
    </form>
  )
}

function planText(row) {
  const cost = usualCost(row)
  return `${formatQty(row.item.qty, row.item.unit)}${cost ? ` · about UGX ${fmt(cost)}` : ''}`
}

function List() {
  const { settings } = useAppSettings()
  const { loading: settingsLoading } = usePersonalSettings()
  const { activeSpace, activeSpaceId } = useSpace()
  const toast = useToast()
  const { addExpense, deleteExpense } = useExpenses()
  const { expenses: history, loading } = useExpensesHistory(ITEM_HISTORY_MONTHS)
  const [openId, setOpenId] = useState(null)
  const [saved, setSaved] = useState([]) // expenses logged here, which can be undone
  const [undoing, setUndoing] = useState(false)
  const today = todayDateStr()
  const budget = settings.budget

  // Entries saved without a connection count too, or the item would stay on the list.
  const [pending, setPending] = useState([])
  useEffect(() => {
    const read = () => setPending(pendingRows('expenses', { spaceId: activeSpaceId }))
    read()
    window.addEventListener('earmark:offline-queue', read)
    return () => window.removeEventListener('earmark:offline-queue', read)
  }, [activeSpaceId])

  // What was just saved counts straight away, until the reload includes it.
  const expenses = useMemo(() => {
    const byId = new Map([...saved, ...pending, ...history].map((e) => [e.id, e]))
    return [...byId.values()]
  }, [saved, pending, history])
  const rows = useMemo(() => trackBudgetItems(budget, expenses, today), [budget, expenses, today])
  const { toBuy, bought, cost } = useMemo(() => shoppingList(rows, today), [rows, today])

  const methodFor = (row) => {
    const last = row.last?.purchases.at(-1)
    const used = expenses.find((e) => e.id === last?.id)?.payment_method
    return used || settings.payment_methods?.[0] || 'Cash'
  }

  /** Resolves to an error message, or null once it's saved. */
  const purchase = async (row, expense) => {
    const { data, error, offline } = await addExpense(expense)
    if (error) return error.message || 'Could not save it'
    if (!offline) {
      setSaved((list) => [...list, data])
      window.dispatchEvent(new CustomEvent('earmark:expenses-synced'))
    }
    setOpenId(null)
    toast(offline ? `${row.item.name} is saved on this device until you’re online` : `Logged ${expense.description} · UGX ${fmt(expense.amount)}`)
    return null
  }

  const undo = async (row, expense) => {
    setUndoing(true)
    const { error } = await deleteExpense(expense.id)
    setUndoing(false)
    if (error) return toast({ tone: 'error', message: error.message })
    setSaved((list) => list.filter((e) => e.id !== expense.id))
    window.dispatchEvent(new CustomEvent('earmark:expenses-synced'))
    toast(`${row.item.name} is back on the list`)
  }

  const undoable = (row) => row.last.purchases.find((p) => saved.some((e) => e.id === p.id) || pending.some((e) => e.id === p.id))

  if (settingsLoading || (loading && !history.length)) return <Spinner />
  // Without a connection there's nothing to work the list out from.
  const cantTell = rows.length > 0 && !history.length && navigator.onLine === false
  return (
    <div className="page budget-page">
      <header className="page-header">
        <div>
          <Link to="/budget" className="inline-link"><ChevronLeft size={14} style={{ verticalAlign: '-2px' }} /> Budget</Link>
          <h1 className="page-title">Shopping list</h1>
          <p className="page-subtitle">
            {activeSpace && <span className="space-subtitle">{activeSpace.name} · </span>}
            Items from your budget that need a refill. Tap one when you’ve bought it.
          </p>
        </div>
      </header>

      {toBuy.length > 0 ? (
        <Card style={{ marginBottom: '1rem' }}>
          <SectionTitle style={{ marginBottom: 4 }}>
            {plural(toBuy.length, 'item')} to buy{cost > 0 && ` · about UGX ${fmt(cost)}`}
          </SectionTitle>
          <ul className="shopping-rows">
            {toBuy.map((row) => {
              const open = openId === row.item.id
              return (
                <li key={row.item.id} className="shopping-row">
                  <button
                    type="button"
                    className="shopping-pick"
                    aria-expanded={open}
                    aria-label={`${row.item.name}, ${planText(row)}, ${stateLabel(row)}. Mark as purchased`}
                    onClick={() => setOpenId(open ? null : row.item.id)}
                  >
                    <span className="shopping-tick" aria-hidden><Check size={14} strokeWidth={3} /></span>
                    <span className="shopping-main">
                      <span className="shopping-top">
                        <strong>{row.item.name}</strong>
                        <span className={`item-state is-${row.state}`}>{stateLabel(row)}</span>
                      </span>
                      <small>{planText(row)}</small>
                    </span>
                  </button>
                  {open && <PurchaseForm row={row} today={today} method={methodFor(row)} onSave={purchase} onCancel={() => setOpenId(null)} />}
                </li>
              )
            })}
          </ul>
        </Card>
      ) : (
        <Card className="budget-empty" style={{ marginBottom: '1rem' }}>
          <ShoppingBasket size={28} aria-hidden />
          <p>
            {cantTell
              ? 'You’re offline, so your list can’t load. It comes back when you reconnect.'
              : rows.length
                ? 'Nothing to buy right now. Items show up here when they run out or are about to.'
                : 'Add the things you buy to your budget, like sugar, 3 kg for a month. They show up here when it’s time to refill.'}
          </p>
          {!rows.length && <Link to="/budget" className="budget-btn" style={{ textDecoration: 'none' }}>Go to Budget</Link>}
        </Card>
      )}

      {bought.length > 0 && (
        <Card>
          <SectionTitle style={{ marginBottom: 4 }}>Bought today</SectionTitle>
          <ul className="shopping-rows">
            {bought.map((row) => {
              const mine = undoable(row)
              return (
                <li key={row.item.id} className="shopping-row is-done">
                  <div className="shopping-pick">
                    <span className="shopping-tick is-done" aria-hidden><Check size={14} strokeWidth={3} /></span>
                    <span className="shopping-main">
                      <strong>{row.item.name}</strong>
                      <small>
                        {row.last.estimated ? 'about ' : ''}{formatQty(row.last.qty, row.item.unit)} · UGX {fmt(row.last.amount)}
                      </small>
                    </span>
                    {mine && (
                      <button type="button" className="budget-btn budget-btn--sm budget-btn--ghost" disabled={undoing} onClick={() => void undo(row, mine)}>
                        Undo
                      </button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        </Card>
      )}
    </div>
  )
}

/** Budget items due for a refill, ticked off as you buy them. Starts afresh when you switch space. */
export default function Shopping() {
  const { activeSpaceId } = useSpace()
  return <List key={activeSpaceId ?? 'mine'} />
}
