import { useMemo, useState } from 'react'
import { Pencil, Trash2, Plus, X, MessageSquareText } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { useAppSettings } from '../context/useAppSettings'
import { useAuth } from '../context/useAuth'
import { useSpace } from '../context/useSpace'
import { useIncome } from '../lib/hooks'
import SpaceSelect from '../components/SpaceSelect'
import AmountField from '../components/AmountField'
import { HOME_CURRENCY, originalLabel, toStoredAmount } from '../lib/currency'
import { useToast } from '../context/toastContext'
import { fmt, getCurrentMonth } from '../lib/constants'
import { incomeSourceOptions, monthIncomeView } from '../lib/income'
import { Card, Btn, Spinner, EmptyState, MonthPicker } from '../components/UI'
import SmsImportModal from '../components/SmsImportModal'

const SOURCE_COLORS = {
  Salary: '#3dbe7a',
  Other: 'var(--muted)',
}

function sourceColor(source, settings) {
  if (SOURCE_COLORS[source]) return SOURCE_COLORS[source]
  const extra = settings.extra_income?.find((r) => r.label === source)
  if (extra) return 'var(--accent)'
  return 'var(--teal)'
}

/** Log new income, or edit `initial` when it's given. */
function AddIncomeForm({ onAdd, onUpdate, initial = null, onClose, sources, paymentMethods }) {
  const editing = Boolean(initial)
  const today = new Date().toISOString().split('T')[0]
  const { user } = useAuth()
  const { activeSpaceId } = useSpace()
  // Only whoever logged an entry moves it between personal and shared.
  const canChooseSpace = !editing || initial.user_id === user?.id
  const knownSource = editing && sources.includes(initial.source)
  const [form, setForm] = useState(() =>
    editing
      ? {
          date: initial.date,
          // Sources not in the list are edited through "Other" so the original name is kept.
          source: knownSource ? initial.source : 'Other',
          customSource: knownSource ? '' : initial.source,
          description: initial.description ?? '',
          amount: String((initial.currency ?? HOME_CURRENCY) !== HOME_CURRENCY ? initial.original_amount : initial.amount ?? ''),
          currency: initial.currency ?? HOME_CURRENCY,
          rate: initial.fx_rate != null ? String(initial.fx_rate) : '',
          payment_method: initial.payment_method,
          shared_profile_id: initial.shared_profile_id ?? null,
        }
      : {
          date: today,
          source: sources[0] ?? 'Salary',
          customSource: '',
          description: '',
          amount: '',
          currency: HOME_CURRENCY,
          rate: '',
          payment_method: paymentMethods[0] ?? 'Bank transfer',
          shared_profile_id: activeSpaceId,
        },
  )
  const paymentOptions =
    editing && !paymentMethods.includes(initial.payment_method) ? [initial.payment_method, ...paymentMethods] : paymentMethods
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  const handleSubmit = async () => {
    const typed = Number(form.amount)
    if (!typed || typed <= 0) {
      setError('Enter a valid amount')
      return
    }
    if (form.currency !== HOME_CURRENCY && !(Number(form.rate) > 0)) {
      setError(`Enter the ${form.currency} rate`)
      return
    }
    const money = toStoredAmount(typed, form.currency, form.rate)
    const source =
      form.source === 'Other' ? form.customSource.trim() || 'Other' : form.source
    if (!source) {
      setError('Choose or enter an income source')
      return
    }
    if (!form.date) {
      setError('Pick a date')
      return
    }
    setSaving(true)
    setError('')
    const fields = {
      date: form.date,
      source,
      description: form.description.trim(),
      ...money,
      payment_method: form.payment_method,
    }
    if (canChooseSpace) fields.shared_profile_id = form.shared_profile_id
    const { error: saveError } = editing ? await onUpdate(initial.id, fields) : await onAdd(fields)
    setSaving(false)
    if (saveError) setError(saveError.message ?? 'Could not save')
    else onClose()
  }

  const field = (label, children) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <label style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>{label}</label>
      {children}
    </div>
  )

  return (
    <div className="modal-backdrop" role="presentation">
      <Card className="modal-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
          <span style={{ fontWeight: 700, fontSize: 16 }}>{editing ? 'Edit income' : 'Log income'}</span>
          <button type="button" onClick={onClose} style={{ background: 'none', color: 'var(--muted)', padding: 4 }}>
            <X size={18} />
          </button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {field('Date received', <input type="date" value={form.date} onChange={(e) => set('date', e.target.value)} />)}
          {field(
            'Source',
            <select value={form.source} onChange={(e) => set('source', e.target.value)}>
              {sources.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>,
          )}
          {form.source === 'Other' &&
            field('Source name', (
              <input
                placeholder="Bonus, gift, refund…"
                value={form.customSource}
                onChange={(e) => set('customSource', e.target.value)}
              />
            ))}
          {field(
            'Note (optional)',
            <input
              placeholder="e.g. March salary, client invoice #12"
              value={form.description}
              onChange={(e) => set('description', e.target.value)}
            />,
          )}
          <AmountField
            value={{ amount: form.amount, currency: form.currency, rate: form.rate }}
            onChange={(v) => setForm((f) => ({ ...f, ...v }))}
          />
          {field(
            'Received via',
            <select value={form.payment_method} onChange={(e) => set('payment_method', e.target.value)}>
              {paymentOptions.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>,
          )}
          {canChooseSpace && (
            <SpaceSelect value={form.shared_profile_id} onChange={(v) => set('shared_profile_id', v)} />
          )}
          {error && <div style={{ color: 'var(--red)', fontSize: 12 }}>{error}</div>}
          <Btn onClick={() => void handleSubmit()} disabled={saving}>
            {saving ? 'Saving…' : editing ? 'Save changes' : 'Add income'}
          </Btn>
        </div>
      </Card>
    </div>
  )
}

function IncomeRow({ entry, color, onDelete, onEdit, deleting, author }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '12px 16px',
        gap: 12,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
        <div style={{ width: 8, height: 8, borderRadius: 2, background: color, flexShrink: 0 }} />
        <button type="button" className="record-row-main" onClick={() => onEdit(entry)} title="Edit income">
          <div style={{ fontWeight: 500, fontSize: 13 }}>
            {entry.description?.trim() || entry.source}
          </div>
          <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 1 }}>
            {entry.source} · {entry.payment_method}
            {originalLabel(entry) && <> · {originalLabel(entry)}</>}
            {author && <> · <span className="entry-author">{author}</span></>}
            {entry._pending && <> · <span className="entry-pending">Waiting to sync</span></>}
          </div>
        </button>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
        <span style={{ fontWeight: 700, fontSize: 14, color: 'var(--green)' }}>+ UGX {fmt(entry.amount)}</span>
        <button
          type="button"
          onClick={() => onEdit(entry)}
          title="Edit income"
          aria-label={`Edit ${entry.description?.trim() || entry.source}`}
          className="expense-receipt-btn"
        >
          <Pencil size={14} />
        </button>
        <button
          type="button"
          onClick={() => onDelete(entry)}
          disabled={deleting === entry.id}
          style={{ background: 'none', color: 'var(--muted)', padding: 4, opacity: deleting === entry.id ? 0.4 : 1 }}
        >
          <Trash2 size={14} />
        </button>
      </div>
    </div>
  )
}

export default function Income() {
  const { settings } = useAppSettings()
  const paymentMethods = settings.payment_methods?.length ? settings.payment_methods : ['Bank transfer']
  const sources = useMemo(() => incomeSourceOptions(settings), [settings])
  const [month, setMonth] = useState(getCurrentMonth())
  const { entries, loading, addIncome, updateIncome, deleteIncome } = useIncome(month)
  const { activeSpace, activeSpaceId, memberName } = useSpace()
  const [editingEntry, setEditingEntry] = useState(null)
  const toast = useToast()
  const addIncomeWithToast = async (fields) => {
    const result = await addIncome(fields)
    if (!result.error) toast(`Logged UGX ${fmt(fields.amount)} from ${fields.source} 💸`)
    return result
  }
  const updateIncomeWithToast = async (id, fields) => {
    const result = await updateIncome(id, fields)
    if (!result.error) toast('Changes saved')
    return result
  }
  const [showForm, setShowForm] = useState(false)
  const [showSms, setShowSms] = useState(false)
  const [deleting, setDeleting] = useState(null)

  const incomeView = useMemo(() => monthIncomeView(settings, entries), [settings, entries])

  const grouped = entries.reduce((acc, row) => {
    if (!acc[row.date]) acc[row.date] = []
    acc[row.date].push(row)
    return acc
  }, {})

  const handleDelete = async (entry) => {
    const label = entry.description?.trim() || entry.source
    setDeleting(entry.id)
    const { error } = await deleteIncome(entry.id)
    setDeleting(null)
    if (error) {
      toast({ tone: 'error', message: `Couldn't delete "${label}". Try again.` })
      return
    }
    toast({
      message: `Deleted "${label}"`,
      action: {
        label: 'Undo',
        onClick: async () => {
          const { error: undoErr } = await addIncome({
            date: entry.date,
            source: entry.source,
            description: entry.description ?? '',
            amount: entry.amount,
            currency: entry.currency ?? HOME_CURRENCY,
            original_amount: entry.original_amount ?? null,
            fx_rate: entry.fx_rate ?? null,
            payment_method: entry.payment_method,
            shared_profile_id: entry.shared_profile_id ?? null,
          })
          toast(undoErr ? { tone: 'error', message: "Couldn't restore it." } : `Restored "${label}"`)
        },
      },
    })
  }


  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1 className="page-title">Income</h1>
          <p className="page-subtitle">
            {activeSpace && <span className="space-subtitle">{activeSpace.name} · </span>}
            Received:{' '}
            <span style={{ color: 'var(--green)', fontWeight: 600 }}>UGX {fmt(incomeView.logged)}</span>
            {!activeSpaceId && incomeView.total > 0 && incomeView.logged !== incomeView.total && (
              <span style={{ color: 'var(--muted)', fontWeight: 400 }}>
                {' '}
                · expected UGX {fmt(incomeView.total)} from Settings
              </span>
            )}
            {incomeView.carried > 0 && (
              <span style={{ color: 'var(--muted)', fontWeight: 400 }}>
                {' '}
                · plus UGX {fmt(incomeView.carried)} carried over from last month
              </span>
            )}
          </p>
        </div>
        <div className="page-header-actions">
          <MonthPicker value={month} onChange={setMonth} />
          <Btn onClick={() => setShowForm(true)} style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
            <Plus size={15} /> Add
          </Btn>
          <Btn variant="ghost" onClick={() => setShowSms(true)} style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
            <MessageSquareText size={15} /> Messages
          </Btn>
        </div>
      </header>

      {showSms && <SmsImportModal onClose={() => setShowSms(false)} />}

      {!activeSpaceId && incomeView.total > 0 && (
        <Card style={{ marginBottom: '1rem' }}>
          <p style={{ fontSize: 13, color: 'var(--muted)', margin: 0, lineHeight: 1.5 }}>
            You&apos;re expecting UGX {fmt(incomeView.salary)} in salary
            {incomeView.extraTotal > 0 && ` plus UGX ${fmt(incomeView.extraTotal)} from other sources`} this month. Log
            each payment as it lands so your dashboard shows what&apos;s really left.
          </p>
        </Card>
      )}

      {showForm && (
        <AddIncomeForm
          onAdd={addIncomeWithToast}
          onClose={() => setShowForm(false)}
          sources={sources}
          paymentMethods={paymentMethods}
        />
      )}

      {editingEntry && (
        <AddIncomeForm
          key={editingEntry.id}
          initial={editingEntry}
          onUpdate={updateIncomeWithToast}
          onClose={() => setEditingEntry(null)}
          sources={sources}
          paymentMethods={paymentMethods}
        />
      )}

      {loading ? (
        <Spinner />
      ) : entries.length === 0 ? (
        <EmptyState
          icon="💵"
          title="No money in yet this month"
          message="When your salary or a side payment lands, log it here so your dashboard shows what's really left."
          action={<Btn onClick={() => setShowForm(true)}>Log income</Btn>}
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {Object.entries(grouped)
            .sort(([a], [b]) => b.localeCompare(a))
            .map(([date, items]) => (
              <div key={date}>
                <div
                  style={{
                    fontSize: 12,
                    fontWeight: 700,
                    color: 'var(--muted)',
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                    marginBottom: 8,
                  }}
                >
                  {format(parseISO(date), 'EEEE, MMM d')}
                  <span style={{ marginLeft: 8, color: 'var(--green)', fontWeight: 600 }}>
                    + UGX {fmt(items.reduce((s, e) => s + Number(e.amount), 0))}
                  </span>
                </div>
                <Card style={{ padding: 0, overflow: 'hidden' }}>
                  {items.map((entry, i) => (
                    <div key={entry.id} style={{ borderTop: i > 0 ? '1px solid var(--border)' : 'none' }}>
                      <IncomeRow
                        entry={entry}
                        color={sourceColor(entry.source, settings)}
                        deleting={deleting}
                        onDelete={handleDelete}
                        onEdit={setEditingEntry}
                        author={activeSpaceId ? memberName(entry.user_id) : null}
                      />
                    </div>
                  ))}
                </Card>
              </div>
            ))}
        </div>
      )}
    </div>
  )
}
