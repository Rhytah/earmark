import { lazy, Suspense, useRef, useState, useMemo, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Trash2, Plus, X, FileSpreadsheet, Paperclip, Receipt, Camera, Pencil, MessageSquareText, Landmark } from 'lucide-react'
import { useAppSettings } from '../context/useAppSettings'
import { useAuth } from '../context/useAuth'
import { useSpace } from '../context/useSpace'
import { useExpenses } from '../lib/hooks'
import SpaceSelect from '../components/SpaceSelect'
import RefillHelper from '../components/RefillHelper'
import QuantityFields from '../components/QuantityFields'
import { itemsInExpense, joinQuantity, normalizeItems, splitQuantity } from '../lib/budgetItems'
import SplitFields from '../components/SplitFields'
import AmountField from '../components/AmountField'
import { HOME_CURRENCY, originalLabel, toStoredAmount } from '../lib/currency'
import { useProfileMembers } from '../lib/useProfileMembers'
import { splitPayload, splitStateFrom } from '../lib/settleUp'
import { parseExpensePasteMode } from '../lib/ledgerPaste'
import {
  attachReceiptToExpense,
  getReceiptSignedUrl,
  removeExpenseReceipt,
  uploadExpenseReceipt,
} from '../lib/expenseReceipts'
import { fmt, getCurrentMonth } from '../lib/constants'
import ExpenseSheetSync from '../components/ExpenseSheetSync'
import { useToast } from '../context/toastContext'
import ScanReceiptModal from '../components/ScanReceiptModal'
import CategorySelect from '../components/CategorySelect'
import CategorySuggestion from '../components/CategorySuggestion'
import { refreshCategoryMemory, suggestCategory, useCategoryMemory } from '../lib/categorySuggest'
import SmsImportModal from '../components/SmsImportModal'
import RouteSuggestion from '../components/RouteSuggestion'
import RepeatNote from '../components/RepeatNote'
import { findRepeat, findRepeats } from '../lib/repeats'
import { useRecordedEntries } from '../lib/useRecordedEntries'
import { isSavingsCategory } from '../lib/setAside'
import { routeExpense, suggestInvestment } from '../lib/entryRouter'
import { investmentRow, moveExpense, saveIncomeEntry, saveInvestmentRows } from '../lib/entryMoves'
import { listRecurring, logRecurring } from '../lib/recurring'
import { incomeSourceOptions } from '../lib/income'
import { Card, Btn, Spinner, EmptyState, MonthPicker } from '../components/UI'
import { format, parseISO } from 'date-fns'
import { confirmAction } from '../lib/confirm'

const StatementCheckModal = lazy(() => import('../components/StatementCheckModal'))

const localToday = () => format(new Date(), 'yyyy-MM-dd')

function ImportPasteModal({ onClose, categories, paymentMethods, onImport }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [errMsg, setErrMsg] = useState('')
  const [parseMode, setParseMode] = useState('auto')

  const pasteOpts = useMemo(() => ({ categories, paymentMethods }), [categories, paymentMethods])

  const { valid, invalid, warnings, format } = useMemo(() => {
    if (!text.trim()) return { valid: [], invalid: [], warnings: [], format: null }
    return parseExpensePasteMode(text, pasteOpts, parseMode)
  }, [text, pasteOpts, parseMode])

  const { settings } = useAppSettings()
  const recorded = useRecordedEntries(valid.map((r) => r.date))
  const repeats = useMemo(
    () =>
      findRepeats(
        valid.map((r, id) => ({
          id,
          date: r.date,
          amounts: [Number(r.amount)],
          text: r.description,
          category: r.category,
          saved: isSavingsCategory(r.category, settings),
        })),
        recorded,
      ),
    [valid, recorded, settings],
  )
  const [skipRepeats, setSkipRepeats] = useState(true)
  const chosen = skipRepeats ? valid.filter((_, id) => !repeats.has(id)) : valid

  const csvSample = `date,category,description,amount,payment_method\n${getCurrentMonth()}-15,${categories[0] || 'Groceries'},Coffee,12000,${paymentMethods[0] || 'Card'}`

  const handleImport = async () => {
    if (!chosen.length) return
    setBusy(true)
    setErrMsg('')
    const rows = chosen.map(({ date, category, description, amount, payment_method }) => ({
      date,
      category,
      description,
      amount,
      payment_method,
    }))
    const { error } = await onImport(rows)
    setBusy(false)
    if (error) setErrMsg(error.message ?? 'Import failed')
    else onClose()
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <Card className="modal-card" style={{ maxWidth: 560 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <span style={{ fontWeight: 700, fontSize: 16 }}>Import from paste</span>
          <button type="button" onClick={onClose} style={{ background: 'none', color: 'var(--muted)', padding: 4 }}>
            <X size={18} />
          </button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
          {[
            ['auto', 'Auto-detect'],
            ['ledger', 'Day book'],
            ['csv', 'CSV'],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setParseMode(id)}
              style={{
                padding: '6px 12px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border2)',
                background: parseMode === id ? 'var(--accent-dim)' : 'var(--surface2)',
                color: 'var(--text)',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {format && (
          <p style={{ fontSize: 12, color: 'var(--accent)', marginBottom: 10, fontWeight: 600 }}>
            Using: {format === 'ledger' ? 'Day book (tabs, e.g. March 1, 2026)' : 'Comma-separated'}
          </p>
        )}

        <p style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 12 }}>
          <strong>Day book:</strong> tab-separated columns{' '}
          <code style={{ fontSize: 11 }}>Day, Date, Income, From, Expense, for</code>. Sub-rows reuse the last date.
          Income-only lines are skipped; lines containing <strong>Totals</strong> are skipped. The <strong>for</strong>{' '}
          column is the expense note; categories are matched to Settings (name match, then heuristics for gym, fuel,
          subscriptions, groceries, etc.).
        </p>
        <p style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 12 }}>
          <strong>CSV:</strong> header with <strong>date</strong>, <strong>category</strong>, <strong>description</strong>,{' '}
          <strong>amount</strong>, <strong>payment</strong> — categories must match Settings exactly.
        </p>

        <details style={{ marginBottom: 12, fontSize: 12, color: 'var(--muted)' }}>
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>CSV example</summary>
          <pre
            style={{
              marginTop: 8,
              padding: 10,
              background: 'var(--surface-solid)',
              borderRadius: 'var(--radius-sm)',
              overflow: 'auto',
              fontSize: 11,
              lineHeight: 1.4,
            }}
          >
            {csvSample}
          </pre>
        </details>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Paste spreadsheet data here (Ctrl+V)…"
          rows={10}
          style={{ minHeight: 180, resize: 'vertical', fontFamily: 'ui-monospace, monospace', fontSize: 11 }}
        />
        <div style={{ display: 'flex', gap: 12, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: 13, color: valid.length ? 'var(--green)' : 'var(--muted)' }}>
            {valid.length} ready to import
          </span>
          {invalid.length > 0 && (
            <span style={{ fontSize: 13, color: 'var(--amber)' }}>{invalid.length} row(s) with errors</span>
          )}
          {(warnings?.length ?? 0) > 0 && (
            <span style={{ fontSize: 13, color: 'var(--amber)' }}>
              {warnings.length} inferred categor{warnings.length === 1 ? 'y' : 'ies'} (see list)
            </span>
          )}
        </div>
        {warnings?.length > 0 && (
          <ul
            style={{
              marginTop: 8,
              maxHeight: 88,
              overflow: 'auto',
              fontSize: 11,
              color: 'var(--muted)',
              paddingLeft: '1.2rem',
            }}
          >
            {warnings.slice(0, 30).map((w) => (
              <li key={`${w.line}-${w.text}`}>
                Line {w.line}: {w.text}
              </li>
            ))}
            {warnings.length > 30 && <li>…and {warnings.length - 30} more</li>}
          </ul>
        )}
        {invalid.length > 0 && (
          <ul
            style={{
              marginTop: 10,
              maxHeight: 120,
              overflow: 'auto',
              fontSize: 12,
              color: 'var(--red)',
              paddingLeft: '1.2rem',
            }}
          >
            {invalid.slice(0, 40).map((x) => (
              <li key={`${x.line}-${x.reason}`}>
                Line {x.line}: {x.reason}
              </li>
            ))}
            {invalid.length > 40 && <li>…and {invalid.length - 40} more</li>}
          </ul>
        )}
        {repeats.size > 0 && (
          <div className="item-ask" role="alert" style={{ marginTop: 10 }}>
            <p>
              <strong>{repeats.size} of these look{repeats.size === 1 ? 's' : ''} already recorded:</strong>{' '}
              {[...repeats.keys()].slice(0, 5).map((id) => `${valid[id].description || valid[id].category} (UGX ${fmt(valid[id].amount)})`).join(', ')}
              {repeats.size > 5 && ` and ${repeats.size - 5} more`}
            </p>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input type="checkbox" checked={skipRepeats} onChange={(e) => setSkipRepeats(e.target.checked)} style={{ width: 'auto' }} />
              Leave {repeats.size === 1 ? 'it' : 'them'} out
            </label>
          </div>
        )}
        {errMsg && <div style={{ color: 'var(--red)', fontSize: 13, marginTop: 10 }}>{errMsg}</div>}
        <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
          <Btn onClick={() => void handleImport()} disabled={busy || !chosen.length}>
            {busy ? 'Importing…' : `Import ${chosen.length} row(s)`}
          </Btn>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Btn>
        </div>
      </Card>
    </div>
  )
}

/** A refill starts at its usual price, so changing how many changes the total. */
const withPriceEach = (parts, total) => ({
  ...parts,
  each: Number(parts.qty) > 0 && Number(total) > 0 ? String(Math.round((Number(total) / Number(parts.qty)) * 100) / 100) : '',
})

/** Add a new expense (starting from `prefill` when there is one), or edit `initial` when it's given. */
function AddForm({ onAdd, onUpdate, initial = null, prefill = null, onClose, categories, paymentMethods }) {
  const editing = Boolean(initial)
  const today = new Date().toISOString().split('T')[0]
  const { user } = useAuth()
  const { activeSpaceId } = useSpace()
  // Only whoever logged an entry moves it between personal and shared. Sheet rows stay
  // personal: the next sync would replace a moved one.
  const canChooseSpace = !editing || (initial.user_id === user?.id && initial.source !== 'google_sheet')
  const [form, setForm] = useState(() =>
    editing
      ? {
          date: initial.date,
          category: initial.category,
          // The quantity is part of the saved description; here it gets its own boxes.
          ...splitQuantity(initial.description),
          each: '',
          // Foreign entries are edited in the currency they were logged in.
          amount: String((initial.currency ?? HOME_CURRENCY) !== HOME_CURRENCY ? initial.original_amount : initial.amount ?? ''),
          currency: initial.currency ?? HOME_CURRENCY,
          rate: initial.fx_rate != null ? String(initial.fx_rate) : '',
          payment_method: initial.payment_method,
          shared_profile_id: initial.shared_profile_id ?? null,
        }
      : {
          date: today,
          category: categories.includes(prefill?.category) ? prefill.category : categories[0] ?? '',
          ...withPriceEach(splitQuantity(prefill?.description), prefill?.amount),
          amount: prefill?.amount ?? '',
          currency: HOME_CURRENCY,
          rate: '',
          payment_method: paymentMethods[0] ?? 'Card',
          shared_profile_id: activeSpaceId,
        },
  )
  // Keep the record's current values selectable even if they're no longer in Settings,
  // so opening the editor never silently changes them.
  const categoryOptions = editing && !categories.includes(initial.category) ? [initial.category, ...categories] : categories
  const paymentOptions =
    editing && !paymentMethods.includes(initial.payment_method) ? [initial.payment_method, ...paymentMethods] : paymentMethods
  // Splitting applies to whichever shared profile the expense will be in.
  const targetSpaceId = canChooseSpace ? form.shared_profile_id : initial.shared_profile_id
  const splitMembers = useProfileMembers(targetSpaceId)
  const [split, setSplit] = useState(() => splitStateFrom(initial))
  const [receiptFile, setReceiptFile] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const memory = useCategoryMemory()
  const { settings } = useAppSettings()
  const toast = useToast()
  // Bills in the space this expense goes to, to spot "this is my Rent".
  const [bills, setBills] = useState([])
  useEffect(() => {
    if (editing) return undefined
    let live = true
    listRecurring(targetSpaceId)
      .then((items) => live && setBills(items))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [editing, targetSpaceId])
  const [dismissedRoutes, setDismissedRoutes] = useState([])
  const [routing, setRouting] = useState(false)
  // Moving an entry elsewhere is for whoever logged it, and not for sheet rows.
  const canReroute = !editing || (initial.user_id === user?.id && initial.source !== 'google_sheet')
  const route = useMemo(() => {
    if (!canReroute || form.description.trim().length < 3) return null
    const amount = toStoredAmount(Number(form.amount) || 0, form.currency, form.rate).amount || 0
    const r = routeExpense(
      { text: form.description, category: form.category, amount, date: form.date },
      { investmentsCategory: settings.investments_category, emergencyCategory: settings.emergency_category, bills: editing ? [] : bills },
    )
    return r && !dismissedRoutes.includes(r.destination) ? r : null
  }, [canReroute, form, settings.investments_category, settings.emergency_category, bills, editing, dismissedRoutes])

  // Until you pick one, the unit is the one your budget item is measured in.
  const lineItems = useMemo(
    () => normalizeItems(settings.budget.find((b) => b.category === form.category)?.items),
    [settings.budget, form.category],
  )
  const unit = form.unit || itemsInExpense(lineItems, { description: form.description })[0]?.item.unit || 'pcs'
  const fullDescription = joinQuantity(form.description, form.qty, unit)

  const recorded = useRecordedEntries([form.date])
  const repeat = useMemo(() => {
    const amount = toStoredAmount(Number(form.amount) || 0, form.currency, form.rate).amount || 0
    // A saved expense only has to be checked against savings: that's the pair that counts twice.
    const entries = editing ? recorded.filter((e) => e.type === 'investment' || e.type === 'saving') : recorded
    const text = form.description
    const saved = isSavingsCategory(form.category, settings) || Boolean(suggestInvestment({ text }))
    return findRepeat({ date: form.date, amounts: [amount], text, category: form.category, saved }, entries)
  }, [editing, form, recorded, settings])

  const acceptRoute = async () => {
    const typed = Number(form.amount)
    if (route.destination !== 'transfer' && (!typed || typed <= 0)) { setError('Enter the amount first'); return }
    if (form.currency !== HOME_CURRENCY && !(Number(form.rate) > 0)) { setError(`Enter the ${form.currency} rate`); return }
    const amount = toStoredAmount(typed || 0, form.currency, form.rate).amount
    const description = fullDescription.trim()
    const sources = incomeSourceOptions(settings)
    const source = /salary|payroll|wages/i.test(description) && sources.includes('Salary') ? 'Salary' : sources.includes('Other') ? 'Other' : sources[0] || 'Other'
    setRouting(true)
    setError('')
    try {
      if (editing) {
        if (
          route.destination === 'transfer' &&
          !(await confirmAction({
            title: 'Delete this expense?',
            message: "Moving your own money between accounts isn't spending, so it shouldn't count against your budget.",
            confirmLabel: 'Delete',
            danger: true,
          }))
        )
          return
        const err = await moveExpense(
          { ...initial, date: form.date, description, amount, payment_method: form.payment_method },
          route.destination === 'transfer' ? 'delete' : route.destination,
          { asset: route.asset || description, tx_type: route.tx_type, source },
        )
        if (err) throw err
        toast(route.emergency ? `Moved to ${route.asset}` : route.destination === 'investment' ? 'Moved to Investments' : route.destination === 'income' ? 'Moved to income' : 'Expense deleted')
      } else if (route.destination === 'investment') {
        const { error: e } = await saveInvestmentRows([
          investmentRow({ date: form.date, asset: route.asset || description, tx_type: route.tx_type, amount, notes: description }),
        ])
        if (e) throw new Error(e.message)
        toast(route.emergency ? `Saved in ${route.asset}` : `Saved to Investments · ${route.asset || description}`)
      } else if (route.destination === 'income') {
        const { error: e } = await saveIncomeEntry({
          date: form.date,
          source,
          description,
          amount,
          payment_method: form.payment_method,
          shared_profile_id: form.shared_profile_id ?? null,
        })
        if (e) throw new Error(e.message)
        toast(`Logged as income · UGX ${fmt(amount)}`)
      } else if (route.destination === 'bill') {
        await logRecurring(route.bill, amount, form.date)
        toast(`${route.bill.name} marked paid`)
      }
      onClose()
    } catch (e) {
      setError(e.message || 'Could not save it there')
    } finally {
      setRouting(false)
    }
  }
  // Once you pick a category yourself, suggestions stop changing it.
  const [categoryTouched, setCategoryTouched] = useState(editing || Boolean(prefill))
  const [suggested, setSuggested] = useState(null)

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  const setQuantity = (patch) =>
    setForm((f) => {
      const next = { ...f, ...patch }
      const total = Number(next.qty) * Number(next.each)
      if (!('unit' in patch) && total > 0) next.amount = String(f.currency === HOME_CURRENCY ? Math.round(total) : Math.round(total * 100) / 100)
      return next
    })

  const setDescription = (value) => {
    const tip = suggestCategory(value, { categories: categoryOptions, memory })
    setSuggested(tip)
    setForm((f) => ({
      ...f,
      description: value,
      category: !categoryTouched && tip ? tip.category : f.category,
    }))
  }

  // Items belong to the space you're in, so they only follow expenses saved there.
  const tracksItems =
    (targetSpaceId ?? null) === (activeSpaceId ?? null) && settings.budget.some((b) => b.items?.length)
  const pickRefill = ({ category, description, price }) => {
    setCategoryTouched(true)
    setSuggested(null)
    setForm((f) => {
      const usual = !f.amount && price && f.currency === HOME_CURRENCY ? String(price) : ''
      return { ...f, category, ...withPriceEach(splitQuantity(description), usual), amount: f.amount || usual }
    })
  }

  const handleSubmit = async () => {
    const typed = Number(form.amount)
    if (!form.amount || isNaN(typed) || typed <= 0) { setError('Enter an amount above 0'); return }
    if (form.currency !== HOME_CURRENCY && !(Number(form.rate) > 0)) { setError(`Enter the ${form.currency} rate`); return }
    const money = toStoredAmount(typed, form.currency, form.rate)
    const amount = money.amount
    if (!form.description.trim()) { setError('Add a description'); return }
    if (!form.date) { setError('Pick a date'); return }
    if (!form.category) { setError('Choose a category, or add a new one'); return }
    let splitFields = {}
    if (targetSpaceId && splitMembers.length) {
      const result = splitPayload(split, amount, { userId: user?.id, initial })
      if (result.error) { setError(result.error); return }
      splitFields = result
    }
    setSaving(true)
    setError('')
    const fields = {
      date: form.date,
      category: form.category,
      description: fullDescription.trim(),
      ...money,
      payment_method: form.payment_method,
    }
    if (canChooseSpace) fields.shared_profile_id = form.shared_profile_id
    Object.assign(fields, splitFields)
    if (editing) {
      const { error: updErr } = await onUpdate(initial.id, fields)
      setSaving(false)
      if (updErr) setError(updErr.message || 'Could not save changes')
      else onClose()
      return
    }
    const { data, error, offline } = await onAdd(fields)
    if (error) { setError(error.message); setSaving(false); return }

    // The expense is saved by now, so the form closes even if the receipt fails: pressing
    // Add again would log it a second time.
    if (receiptFile && offline) toast('Saved on this device for now. Attach the receipt once it has synced.')
    if (receiptFile && !offline && data?.id) {
      try {
        const { path, name } = await uploadExpenseReceipt(receiptFile, data.id)
        await attachReceiptToExpense(data.id, path, name)
      } catch (uploadErr) {
        toast({ tone: 'error', message: `The expense is saved, but its receipt didn't upload. Attach it from the list. ${uploadErr.message || ''}`.trim() })
      }
    }

    setSaving(false)
    onClose()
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
          <span style={{ fontWeight: 700, fontSize: 16 }}>{editing ? 'Edit expense' : 'Log expense'}</span>
          <button onClick={onClose} style={{ background: 'none', color: 'var(--muted)', padding: 4 }}><X size={18} /></button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {editing && initial.source === 'google_sheet' && (
            <div className="form-note form-note-warn">
              This expense came from your Google Sheet. The next sync replaces it with the sheet&apos;s version, so fix
              it in the sheet to make the change stick.
            </div>
          )}
          {field('Date', <input type="date" value={form.date} onChange={e => set('date', e.target.value)} />)}
          {field('Category', (
            <>
              <CategorySelect
                value={form.category}
                categories={categoryOptions}
                spaceId={targetSpaceId}
                onChange={(cat) => {
                  setCategoryTouched(true)
                  set('category', cat)
                }}
              />
              <CategorySuggestion
                suggestion={suggested}
                current={form.category}
                onUse={(cat) => {
                  setCategoryTouched(true)
                  set('category', cat)
                }}
              />
            </>
          ))}
          {field('Description', <input placeholder="e.g. Sugar, petrol, lunch at Java" value={form.description} onChange={e => setDescription(e.target.value)} />)}
          {tracksItems && (
            <RefillHelper
              budget={settings.budget}
              expense={{
                id: initial?.id,
                date: form.date,
                category: form.category,
                description: fullDescription,
                amount: toStoredAmount(Number(form.amount) || 0, form.currency, form.rate).amount || 0,
              }}
              today={localToday()}
              onPick={editing ? null : pickRefill}
            />
          )}
          <RouteSuggestion
            suggestion={repeat ? null : route}
            editing={editing}
            busy={routing}
            onAccept={() => void acceptRoute()}
            onDismiss={() => setDismissedRoutes((d) => [...d, route.destination])}
          />
          <QuantityFields
            value={{ qty: form.qty, unit, each: form.each }}
            amount={form.amount}
            currency={form.currency}
            onChange={setQuantity}
          />
          <AmountField
            label={Number(form.qty) > 0 ? 'Total amount' : 'Amount'}
            value={{ amount: form.amount, currency: form.currency, rate: form.rate }}
            // A total typed by hand is what was paid, so the price of one follows from it.
            onChange={(v) => setForm((f) => ({ ...f, ...v, each: v.amount === f.amount && v.currency === f.currency ? f.each : '' }))}
          />
          {field('Payment method', (
            <select value={form.payment_method} onChange={e => set('payment_method', e.target.value)}>
              {paymentOptions.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          ))}
          {canChooseSpace && (
            <SpaceSelect value={form.shared_profile_id} onChange={(v) => set('shared_profile_id', v)} />
          )}
          {targetSpaceId && (
            <SplitFields
              members={splitMembers}
              amount={toStoredAmount(Number(form.amount) || 0, form.currency, form.rate).amount || 0}
              value={split}
              onChange={setSplit}
            />
          )}
          {!editing && field(
            'Receipt (optional)',
            <div className="receipt-upload">
              <input
                type="file"
                accept="image/*,.pdf,application/pdf"
                onChange={(e) => setReceiptFile(e.target.files?.[0] ?? null)}
              />
              {receiptFile && (
                <span className="receipt-upload-name">
                  <Paperclip size={14} /> {receiptFile.name}
                </span>
              )}
            </div>,
          )}
          <RepeatNote entry={repeat} question={editing ? 'If it’s the same money, delete this expense so it isn’t counted twice.' : undefined}>
            {!editing && <button type="button" onClick={onClose} disabled={saving}>Don&apos;t add it</button>}
          </RepeatNote>
          {error && <div style={{ color: 'var(--red)', fontSize: 12 }}>{error}</div>}
          <Btn onClick={handleSubmit} disabled={saving}>
            {saving ? 'Saving…' : editing ? 'Save changes' : repeat ? 'Add it anyway' : 'Add expense'}
          </Btn>
        </div>
      </Card>
    </div>
  )
}

const SWIPE_REVEAL = 88

/**
 * Touch-only swipe-left-to-delete. A short swipe reveals a Delete button; a long
 * one deletes straight away. Mouse users never trigger it (no touch events).
 */
function SwipeToDelete({ onDelete, label, disabled, children }) {
  const frontRef = useRef(null)
  const gesture = useRef(null)
  const offsetRef = useRef(0)
  const [open, setOpen] = useState(false)

  const setOffset = (x, animate) => {
    offsetRef.current = x
    const el = frontRef.current
    if (!el) return
    el.style.transition = animate ? 'transform 0.25s var(--ease)' : 'none'
    el.style.transform = x ? `translateX(${x}px)` : ''
  }

  const close = () => {
    setOffset(0, true)
    setOpen(false)
  }

  const runDelete = async () => {
    try {
      await onDelete()
    } finally {
      // Still mounted means the delete was cancelled or failed: put the row back.
      if (frontRef.current) close()
    }
  }

  const onTouchStart = (e) => {
    if (disabled) return
    const t = e.touches[0]
    gesture.current = { x: t.clientX, y: t.clientY, start: offsetRef.current, axis: null }
  }

  const onTouchMove = (e) => {
    const g = gesture.current
    if (!g) return
    const t = e.touches[0]
    const dx = t.clientX - g.x
    const dy = t.clientY - g.y
    if (!g.axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
      g.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
    }
    if (g.axis !== 'x') return
    const width = frontRef.current?.offsetWidth || 320
    setOffset(Math.max(-width, Math.min(0, g.start + dx)), false)
  }

  const onTouchEnd = () => {
    const g = gesture.current
    gesture.current = null
    if (!g || g.axis !== 'x') return
    const width = frontRef.current?.offsetWidth || 320
    const x = offsetRef.current
    if (x < -width * 0.55) {
      setOffset(-width, true)
      void runDelete()
    } else if (x < -40) {
      setOffset(-SWIPE_REVEAL, true)
      setOpen(true)
    } else {
      close()
    }
  }

  return (
    <div className="swipe-row">
      <button
        type="button"
        className="swipe-row-action"
        onClick={() => void runDelete()}
        tabIndex={open ? 0 : -1}
        aria-hidden={!open}
        aria-label={`Delete ${label}`}
      >
        <Trash2 size={18} />
        <span>Delete</span>
      </button>
      <div
        ref={frontRef}
        className="swipe-row-front"
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchEnd}
        onClickCapture={(e) => {
          // While open, a tap on the row just closes it instead of editing.
          if (open) {
            e.preventDefault()
            e.stopPropagation()
            close()
          }
        }}
      >
        {children}
      </div>
    </div>
  )
}

function ExpenseRow({ expense, catColor, onDelete, onEdit, onReceiptUpdated, deleting, author, canAttach }) {
  const fileRef = useRef(null)
  const [receiptBusy, setReceiptBusy] = useState(false)

  const openReceipt = async () => {
    if (!expense.receipt_path) return
    setReceiptBusy(true)
    try {
      const url = await getReceiptSignedUrl(expense.receipt_path)
      if (url) window.open(url, '_blank', 'noopener,noreferrer')
    } finally {
      setReceiptBusy(false)
    }
  }

  const attachReceipt = async (file) => {
    if (!file) return
    setReceiptBusy(true)
    try {
      const { path, name } = await uploadExpenseReceipt(file, expense.id)
      const updated = await attachReceiptToExpense(expense.id, path, name)
      onReceiptUpdated(updated)
    } finally {
      setReceiptBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <div className="expense-row">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
        <div style={{ width: 8, height: 8, borderRadius: 2, background: catColor, flexShrink: 0 }} />
        <button type="button" className="record-row-main" onClick={() => onEdit(expense)} title="Edit expense">
          <div
            style={{
              fontWeight: 500,
              fontSize: 13,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {expense.description}
          </div>
          <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 1, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <span>{expense.category}</span>
            <span>·</span>
            <span>{expense.payment_method}</span>
            {originalLabel(expense) && (
              <>
                <span>·</span>
                <span>{originalLabel(expense)}</span>
              </>
            )}
            {author && (
              <>
                <span>·</span>
                <span className="entry-author">{author}</span>
              </>
            )}
            {expense._pending && (
              <>
                <span>·</span>
                <span className="entry-pending">Waiting to sync</span>
              </>
            )}
            {expense.source === 'google_sheet' && (
              <>
                <span>·</span>
                <span>Sheet</span>
              </>
            )}
            {expense.receipt_name && (
              <>
                <span>·</span>
                <span>{expense.receipt_name}</span>
              </>
            )}
          </div>
        </button>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
        <span className="expense-row-amount">UGX {fmt(expense.amount)}</span>
        <button
          type="button"
          onClick={() => onEdit(expense)}
          title="Edit expense"
          aria-label={`Edit ${expense.description || expense.category}`}
          className="expense-receipt-btn expense-row-edit"
        >
          <Pencil size={14} />
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*,.pdf,application/pdf"
          style={{ display: 'none' }}
          onChange={(e) => void attachReceipt(e.target.files?.[0])}
        />
        {expense.receipt_path ? (
          <button
            type="button"
            onClick={() => void openReceipt()}
            disabled={receiptBusy}
            title="View receipt"
            className="expense-receipt-btn"
          >
            <Receipt size={14} />
          </button>
        ) : canAttach && !expense._pending && (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={receiptBusy}
            title="Attach receipt"
            className="expense-receipt-btn"
          >
            <Paperclip size={14} />
          </button>
        )}
        <button
          type="button"
          onClick={() => onDelete(expense)}
          disabled={deleting === expense.id}
          className="expense-row-delete"
          aria-label={`Delete ${expense.description || expense.category}`}
          title="Delete expense"
          style={{ opacity: deleting === expense.id ? 0.4 : 1 }}
        >
          <Trash2 size={14} />
        </button>
      </div>
    </div>
  )
}

export default function Expenses() {
  const { settings } = useAppSettings()
  const categories = settings.budget.map((b) => b.category)
  const paymentMethods = settings.payment_methods?.length ? settings.payment_methods : ['Card']
  const [month, setMonth] = useState(getCurrentMonth())
  const { expenses, loading, addExpense, addExpensesBulk, updateExpense, deleteExpense, refetch } = useExpenses(month)
  const { user } = useAuth()
  const { activeSpace, activeSpaceId, memberName } = useSpace()
  const [searchParams, setSearchParams] = useSearchParams()
  const [showForm, setShowForm] = useState(false)
  const [prefill, setPrefill] = useState(null)
  const toast = useToast()
  const [editingExpense, setEditingExpense] = useState(null)
  const [showScan, setShowScan] = useState(false)
  const [showCsv, setShowCsv] = useState(false)
  const [showSms, setShowSms] = useState(false)
  const [showStatement, setShowStatement] = useState(false)
  const [deleting, setDeleting] = useState(null)
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')

  useEffect(() => {
    // Deep links: /expenses?add=1 (with &for=Groceries&what=Sugar 3 kg&amount=15000 to fill it in), ?scan=1, ?sms=1, ?statement=1, ?category=Groceries&month=2026-11, ?q=coffee
    // The URL is outside input that arrives after render, then gets cleared — an effect is right here.
    if (![...searchParams.keys()].length) return
    /* eslint-disable react-hooks/set-state-in-effect */
    if (searchParams.get('scan') === '1') setShowScan(true)
    if (searchParams.get('sms') === '1') setShowSms(true)
    if (searchParams.get('statement') === '1') setShowStatement(true)
    if (searchParams.get('add') === '1') {
      const what = searchParams.get('what')
      const line = searchParams.get('for')
      setPrefill(
        what
          ? { category: line, description: what.slice(0, 200), amount: String(Number(searchParams.get('amount')) || '') }
          : null,
      )
      setShowForm(true)
    }
    const cat = searchParams.get('category')
    if (cat) {
      setCategoryFilter(cat)
      setSearch('')
    }
    const q = searchParams.get('q')
    if (q) {
      setSearch(q.slice(0, 80))
      if (!cat) setCategoryFilter('')
    }
    const m = searchParams.get('month')
    if (m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m)) setMonth(m)
    /* eslint-enable react-hooks/set-state-in-effect */
    setSearchParams({}, { replace: true })
  }, [searchParams, setSearchParams])

  const needle = search.trim().toLowerCase()
  const visible = expenses.filter((e) => {
    if (categoryFilter && e.category !== categoryFilter) return false
    if (!needle) return true
    return [e.description, e.category, e.payment_method]
      .some((v) => String(v || '').toLowerCase().includes(needle))
  })
  const filtering = Boolean(needle || categoryFilter)
  const usedCategories = [...new Set(expenses.map((e) => e.category))].sort((a, b) => a.localeCompare(b))

  const grouped = visible.reduce((acc, e) => {
    const d = e.date
    if (!acc[d]) acc[d] = []
    acc[d].push(e)
    return acc
  }, {})

  const total = expenses.reduce((s, e) => s + e.amount, 0)

  const handleDelete = async (expense) => {
    const label = expense.description || expense.category
    // Items from one scanned receipt share its file; deleting one item keeps the file for the others.
    const sharedReceipt =
      Boolean(expense.receipt_path) &&
      expenses.some((o) => o.id !== expense.id && o.receipt_path === expense.receipt_path)
    const losesReceipt = expense.receipt_path && !sharedReceipt
    // A deleted receipt file can't be brought back, so those still ask first.
    if (
      losesReceipt &&
      !(await confirmAction({
        title: `Delete "${label}"?`,
        message: `UGX ${fmt(expense.amount)}. Its receipt photo is deleted too and can't be brought back.`,
        confirmLabel: 'Delete',
        danger: true,
      }))
    )
      return
    setDeleting(expense.id)
    if (losesReceipt) {
      try {
        await removeExpenseReceipt(expense)
      } catch {
        // expense row may still delete even if storage fails
      }
    }
    const { error } = await deleteExpense(expense.id)
    setDeleting(null)
    if (error) {
      toast({ tone: 'error', message: `Couldn't delete "${label}". Try again.` })
      return
    }
    toast({
      message: `Deleted "${label}"`,
      action: losesReceipt
        ? undefined
        : {
            label: 'Undo',
            onClick: async () => {
              const { error: undoErr } = await addExpense({
                date: expense.date,
                category: expense.category,
                description: expense.description,
                amount: expense.amount,
                currency: expense.currency ?? HOME_CURRENCY,
                original_amount: expense.original_amount ?? null,
                fx_rate: expense.fx_rate ?? null,
                payment_method: expense.payment_method,
                shared_profile_id: expense.shared_profile_id ?? null,
                source: expense.source,
                sheet_row_key: expense.sheet_row_key ?? null,
                // A restored entry is yours; someone else's receipt file stays in their folder.
                receipt_path: expense.user_id === user?.id ? expense.receipt_path ?? null : null,
                receipt_name: expense.user_id === user?.id ? expense.receipt_name ?? null : null,
              })
              toast(undoErr ? { tone: 'error', message: "Couldn't restore it." } : `Restored "${label}"`)
              if (!undoErr) void refetch()
            },
          },
    })
  }

  const addExpenseWithToast = async (fields) => {
    const result = await addExpense(fields)
    if (!result.error) {
      refreshCategoryMemory()
      toast(
        result.offline
          ? `Saved ${fields.description || fields.category} on this device. It syncs when you're back online.`
          : `Added ${fields.description || fields.category} · UGX ${fmt(fields.amount)}`,
      )
    }
    return result
  }

  const catColor = (cat) => settings.budget.find((b) => b.category === cat)?.color || 'var(--muted)'

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1 className="page-title">Expenses</h1>
          <p className="page-subtitle">
            {activeSpace && <span className="space-subtitle">{activeSpace.name} · </span>}
            Total:{' '}
            <span style={{ color: 'var(--text)', fontWeight: 600 }}>UGX {fmt(total)}</span>
          </p>
        </div>
        <div className="page-header-actions">
          <MonthPicker value={month} onChange={setMonth} />
          <Btn onClick={() => setShowForm(true)} style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
            <Plus size={15} /> Add
          </Btn>
          <Btn variant="ghost" onClick={() => setShowScan(true)} style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
            <Camera size={15} /> Scan
          </Btn>
          <Btn variant="ghost" onClick={() => setShowCsv(true)} style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
            <FileSpreadsheet size={15} /> CSV
          </Btn>
          <Btn variant="ghost" onClick={() => setShowSms(true)} style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
            <MessageSquareText size={15} /> Messages
          </Btn>
          <Btn variant="ghost" onClick={() => setShowStatement(true)} style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
            <Landmark size={15} /> Statement
          </Btn>
        </div>
      </header>

      {showCsv && (
        <ImportPasteModal
          categories={categories}
          paymentMethods={paymentMethods}
          onImport={(rows) => addExpensesBulk(rows)}
          onClose={() => setShowCsv(false)}
        />
      )}

      {showSms && <SmsImportModal onClose={() => setShowSms(false)} />}

      {showStatement && (
        <Suspense fallback={null}>
          <StatementCheckModal onClose={() => setShowStatement(false)} />
        </Suspense>
      )}

      {showScan && (
        <ScanReceiptModal
          categories={categories}
          paymentMethods={paymentMethods}
          onAdd={addExpense}
          onAddMany={addExpensesBulk}
          onClose={() => {
            setShowScan(false)
            refreshCategoryMemory()
            void refetch()
          }}
        />
      )}

      {showForm && (
        <AddForm
          key={prefill?.description ?? 'new'}
          prefill={prefill}
          onAdd={addExpenseWithToast}
          onClose={() => {
            setShowForm(false)
            setPrefill(null)
          }}
          categories={categories}
          paymentMethods={paymentMethods}
        />
      )}

      {editingExpense && (
        <AddForm
          key={editingExpense.id}
          initial={editingExpense}
          onUpdate={async (id, fields) => {
            const result = await updateExpense(id, fields)
            // Date may have moved to another month; reload so the list stays correct.
            if (!result.error) {
              await refetch()
              toast('Changes saved')
            }
            return result
          }}
          onClose={() => setEditingExpense(null)}
          categories={categories}
          paymentMethods={paymentMethods}
        />
      )}

      {!loading && expenses.length > 0 && (
        <>
          <div className="expense-filters">
            <input
              type="search"
              placeholder="Search expenses"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search expenses"
            />
            <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} aria-label="Filter by category">
              <option value="">All categories</option>
              {usedCategories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          {filtering && (
            <p className="expense-filter-summary">
              {visible.length} of {expenses.length} expenses · UGX {fmt(visible.reduce((s, e) => s + e.amount, 0))}
            </p>
          )}
        </>
      )}

      {loading ? <Spinner /> : expenses.length === 0 ? (
        <EmptyState
          icon="🧾"
          title="A clean slate"
          message="Nothing spent this month yet. Log something by hand, or snap a receipt and let Earmark read it."
          action={
            <>
              <Btn onClick={() => setShowForm(true)}>Add an expense</Btn>
              <Btn variant="ghost" onClick={() => setShowScan(true)}>Scan a receipt</Btn>
            </>
          }
        />
      ) : visible.length === 0 ? (
        <EmptyState
          icon="🔍"
          title="No matches"
          message="Nothing this month matches that search or category."
          action={
            <Btn variant="ghost" onClick={() => { setSearch(''); setCategoryFilter('') }}>Clear filters</Btn>
          }
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {Object.entries(grouped).sort(([a],[b]) => b.localeCompare(a)).map(([date, items]) => (
            <div key={date}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)', letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: 8 }}>
                {format(parseISO(date), 'EEEE, MMM d')}
                <span style={{ marginLeft: 8, color: 'var(--text)', fontWeight: 400 }}>
                  UGX {fmt(items.reduce((s, e) => s + e.amount, 0))}
                </span>
              </div>
              <Card style={{ padding: 0, overflow: 'hidden' }}>
                {items.map((e, i) => (
                  <div key={e.id} style={{ borderTop: i > 0 ? '1px solid var(--border)' : 'none' }}>
                    <SwipeToDelete
                      onDelete={() => handleDelete(e)}
                      label={e.description || e.category}
                      disabled={deleting === e.id}
                    >
                      <ExpenseRow
                        expense={e}
                        catColor={catColor(e.category)}
                        deleting={deleting}
                        onDelete={handleDelete}
                        onEdit={setEditingExpense}
                        onReceiptUpdated={() => void refetch()}
                        author={
                          activeSpaceId
                            ? `${memberName(e.paid_by || e.user_id)} paid${e.split?.mode === 'none' ? ' · not split' : e.split?.mode === 'custom' ? ' · custom split' : ''}`
                            : null
                        }
                        canAttach={e.user_id === user?.id}
                      />
                    </SwipeToDelete>
                  </div>
                ))}
              </Card>
            </div>
          ))}
        </div>
      )}

      <div style={{ marginTop: 24 }}>
        <ExpenseSheetSync />
      </div>
    </div>
  )
}
