import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarClock, Pencil, Plus, Trash2, X } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { useAppSettings } from '../context/useAppSettings'
import { useAuth } from '../context/useAuth'
import { useSpace } from '../context/useSpace'
import { useToast } from '../context/toastContext'
import { fmt } from '../lib/constants'
import { incomeSourceOptions } from '../lib/income'
import {
  FREQUENCIES,
  deleteRecurring,
  dueDate,
  groupBills,
  listRecurring,
  monthlyEquivalent,
  saveRecurring,
} from '../lib/recurring'
import CategorySelect from '../components/CategorySelect'
import BillsBudgetCard from '../components/BillsBudgetCard'
import BillRow from '../components/BillRow'
import BillRemindersPrompt from '../components/BillRemindersPrompt'
import SpaceSelect from '../components/SpaceSelect'
import { Btn, Card, EmptyState, SectionTitle, Spinner } from '../components/UI'
import { confirmAction } from '../lib/confirm'

const today = () => new Date().toISOString().slice(0, 10)

function BillForm({ initial, onClose, onSaved }) {
  const { settings } = useAppSettings()
  const { user } = useAuth()
  const { activeSpaceId } = useSpace()
  const editing = Boolean(initial?.id)
  const categories = settings.budget.map((b) => b.category)
  const sources = incomeSourceOptions(settings)
  const paymentMethods = settings.payment_methods?.length ? settings.payment_methods : ['Card']
  const [form, setForm] = useState(() => ({
    kind: initial?.kind ?? 'expense',
    name: initial?.name ?? '',
    category: initial?.category ?? categories[0] ?? '',
    amount: initial?.amount ? String(initial.amount) : '',
    payment_method: initial?.payment_method || paymentMethods[0] || '',
    frequency: initial?.frequency ?? 'monthly',
    // Editing changes the schedule from the next due date onwards.
    anchor_date: initial?.next_due ?? today(),
    auto_log: initial?.auto_log ?? false,
    remind_days_before: String(initial?.remind_days_before ?? 3),
    active: initial?.active ?? true,
    shared_profile_id: editing ? initial.shared_profile_id : activeSpaceId,
  }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))
  const canMove = !editing || initial.user_id === user?.id

  const categoryOptions = sources.includes(form.category) || !form.category ? sources : [form.category, ...sources]
  const preview = [1, 2].map((i) => dueDate(form.anchor_date || today(), form.frequency, i))

  const submit = async () => {
    const amount = Number(form.amount)
    if (!form.name.trim()) return setError('Give it a name, like Rent or DStv')
    if (!amount || amount <= 0) return setError('Enter an amount above 0')
    if (!form.anchor_date) return setError('Pick when it is next due')
    setBusy(true)
    setError('')
    try {
      const fields = {
        kind: form.kind,
        name: form.name.trim(),
        category: form.category || (form.kind === 'expense' ? 'Bills' : 'Other'),
        amount,
        payment_method: form.payment_method,
        frequency: form.frequency,
        anchor_date: form.anchor_date,
        auto_log: form.auto_log,
        remind_days_before: Math.min(30, Math.max(0, Number(form.remind_days_before) || 0)),
        active: form.active,
      }
      if (canMove) fields.shared_profile_id = form.shared_profile_id
      // A changed schedule restarts its count from the new first due date.
      const scheduleChanged =
        editing && (form.anchor_date !== initial.next_due || form.frequency !== initial.frequency)
      if (!editing || scheduleChanged) {
        fields.period_index = 0
      } else {
        // Same schedule: leave anchor and count alone, or the next due date would jump ahead.
        delete fields.anchor_date
        delete fields.frequency
      }
      await saveRecurring(editing ? { id: initial.id, ...fields } : fields)
      onSaved(editing ? 'Saved' : `Added ${fields.name}`)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  const field = (label, children) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <label style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>{label}</label>
      {children}
    </div>
  )

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={editing ? 'Edit recurring item' : 'Add recurring item'}>
      <Card className="modal-card">
        <div className="shared-modal-head">
          <span>{editing ? 'Edit recurring item' : 'Add a bill or recurring income'}</span>
          <button type="button" className="shared-icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="shared-checks">
            <label>
              <input type="radio" checked={form.kind === 'expense'} onChange={() => setForm((f) => ({ ...f, kind: 'expense', category: categories[0] ?? '' }))} /> Bill / expense
            </label>
            <label>
              <input type="radio" checked={form.kind === 'income'} onChange={() => setForm((f) => ({ ...f, kind: 'income', category: sources[0] ?? 'Salary' }))} /> Income
            </label>
          </div>
          {field('Name', <input placeholder={form.kind === 'expense' ? 'Rent, Yaka, DStv, school fees…' : 'Salary, rent from tenant…'} value={form.name} onChange={(e) => set('name', e.target.value)} />)}
          {field(
            form.kind === 'expense' ? 'Category' : 'Source',
            form.kind === 'expense' ? (
              <CategorySelect value={form.category} categories={categories} spaceId={form.shared_profile_id ?? null} onChange={(c) => set('category', c)} />
            ) : (
              <select value={form.category} onChange={(e) => set('category', e.target.value)}>
                {categoryOptions.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            ),
          )}
          {field('Amount (UGX)', <input type="number" min={0} placeholder="0" value={form.amount} onChange={(e) => set('amount', e.target.value)} />)}
          {field(
            form.kind === 'expense' ? 'Paid with' : 'Received via',
            <select value={form.payment_method} onChange={(e) => set('payment_method', e.target.value)}>
              {paymentMethods.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>,
          )}
          {field(
            'Repeats',
            <select value={form.frequency} onChange={(e) => set('frequency', e.target.value)}>
              {FREQUENCIES.map((f) => (
                <option key={f.value} value={f.value}>{f.label}</option>
              ))}
            </select>,
          )}
          {field(
            'Next due',
            <>
              <input type="date" value={form.anchor_date} onChange={(e) => set('anchor_date', e.target.value)} />
              <span className="shared-muted">
                Then {preview.map((d) => format(parseISO(d), 'MMM d')).join(', ')}…
              </span>
            </>,
          )}
          {field(
            'Remind me',
            <select value={form.remind_days_before} onChange={(e) => set('remind_days_before', e.target.value)}>
              {[0, 1, 2, 3, 5, 7, 14].map((n) => (
                <option key={n} value={n}>{n === 0 ? 'On the day' : `${n} day${n === 1 ? '' : 's'} before`}</option>
              ))}
            </select>,
          )}
          <label className="shared-option" style={{ alignItems: 'center' }}>
            <input type="checkbox" checked={form.auto_log} onChange={(e) => set('auto_log', e.target.checked)} />
            <span>
              <strong>Log it automatically</strong>
              <span className="shared-option-help">On the due date, Earmark adds it to your {form.kind === 'expense' ? 'expenses' : 'income'} for you. Leave off for bills whose amount changes.</span>
            </span>
          </label>
          {editing && (
            <label className="shared-checks">
              <span>
                <input type="checkbox" checked={form.active} onChange={(e) => set('active', e.target.checked)} /> Active
              </span>
            </label>
          )}
          {canMove && <SpaceSelect value={form.shared_profile_id} onChange={(v) => set('shared_profile_id', v)} />}
          {error && <div className="shared-error">{error}</div>}
          <Btn onClick={() => void submit()} disabled={busy}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Add'}</Btn>
        </div>
      </Card>
    </div>
  )
}

export default function Bills() {
  const { activeSpaceId, activeSpace } = useSpace()
  const toast = useToast()
  const [items, setItems] = useState(null)
  const [editing, setEditing] = useState(null) // {} = new
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      setItems(await listRecurring(activeSpaceId))
    } catch (err) {
      setError(err.message)
      setItems([])
    }
  }, [activeSpaceId])

  useEffect(() => {
    void Promise.resolve().then(() => load())
    const reload = () => void load()
    window.addEventListener('earmark:recurring-changed', reload)
    return () => window.removeEventListener('earmark:recurring-changed', reload)
  }, [load])

  const groups = useMemo(() => groupBills(items || []), [items])
  const inactive = (items || []).filter((i) => !i.active)
  const monthlyOut = (items || []).filter((i) => i.active && i.kind === 'expense').reduce((s, i) => s + monthlyEquivalent(i), 0)
  const monthlyIn = (items || []).filter((i) => i.active && i.kind === 'income').reduce((s, i) => s + monthlyEquivalent(i), 0)

  const remove = async (item) => {
    const ok = await confirmAction({
      title: `Delete ${item.name}?`,
      message: 'Reminders stop. Entries already logged from it are kept.',
      confirmLabel: 'Delete',
      danger: true,
    })
    if (!ok) return
    try {
      await deleteRecurring(item.id)
      toast(`Deleted ${item.name}`)
    } catch (err) {
      toast({ tone: 'error', message: err.message })
    }
  }

  const section = (title, list) =>
    list.length > 0 && (
      <>
        <SectionTitle>{title}</SectionTitle>
        <Card style={{ padding: 0, overflow: 'hidden', marginBottom: '1rem' }}>
          {list.map((item, i) => (
            <div key={item.id} style={{ borderTop: i ? '1px solid var(--border)' : 'none' }}>
              <BillRow
                item={item}
                actions={
                  <>
                    <button type="button" className="shared-icon-btn" onClick={() => setEditing(item)} aria-label={`Edit ${item.name}`}>
                      <Pencil size={15} />
                    </button>
                    <button type="button" className="shared-icon-btn" onClick={() => void remove(item)} aria-label={`Delete ${item.name}`}>
                      <Trash2 size={15} />
                    </button>
                  </>
                }
              />
            </div>
          ))}
        </Card>
      </>
    )

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1 className="page-title">Bills</h1>
          <p className="page-subtitle">
            {activeSpace && <span className="space-subtitle">{activeSpace.name} · </span>}
            About UGX {fmt(monthlyOut)} a month going out
            {monthlyIn > 0 ? `, UGX ${fmt(monthlyIn)} coming in` : ''}
          </p>
        </div>
        <div className="page-header-actions">
          <Btn onClick={() => setEditing({})} className="shared-btn-icon">
            <Plus size={15} /> Add
          </Btn>
        </div>
      </header>

      {error && <div className="shared-error">{error}</div>}

      {/* Reminders cover your own bills, not a shared space's. */}
      {!activeSpaceId && items?.length > 0 && <BillRemindersPrompt />}

      {editing && (
        <BillForm
          key={editing.id ?? editing.name ?? 'new'}
          initial={editing.name ? editing : null}
          onClose={() => setEditing(null)}
          onSaved={(msg) => {
            setEditing(null)
            toast(msg)
          }}
        />
      )}

      {items === null ? (
        <Spinner />
      ) : items.length === 0 ? (
        <>
        <EmptyState
          icon={<CalendarClock size={28} />}
          title="No recurring bills yet"
          message="Add rent, school fees, Yaka, DStv, data bundles or your salary. Earmark reminds you before they're due and can log them for you."
          action={<Btn onClick={() => setEditing({})}>Add a bill</Btn>}
        />
        <BillsBudgetCard bills={items} monthlyOut={0} onAddBill={setEditing} />
        </>
      ) : (
        <>
          {section('Overdue', groups.overdue)}
          {section('Coming up', groups.soon)}
          {section('Later', groups.later)}
          <BillsBudgetCard bills={items} monthlyOut={monthlyOut} onAddBill={setEditing} />
          {section('Paused', inactive.map((i) => ({ ...i, days: null })))}
        </>
      )}
    </div>
  )
}
