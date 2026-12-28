import { useEffect, useRef, useState } from 'react'
import { Camera, FileUp, Paperclip, Plus, Sparkles, Trash2, X } from 'lucide-react'
import { scanReceipt, scanReceiptWithAi } from '../lib/receiptScan'
import { itemsAfterAiScan } from '../lib/receiptFromText'
import { attachReceiptToExpense, attachReceiptToExpenses, uploadExpenseReceipt } from '../lib/expenseReceipts'
import { fmt } from '../lib/constants'
import CategorySelect from './CategorySelect'
import { useSpace } from '../context/useSpace'
import { suggestCategory, useCategoryMemory } from '../lib/categorySuggest'
import { useToast } from '../context/toastContext'
import { findRepeat } from '../lib/repeats'
import { useRecordedEntries } from '../lib/useRecordedEntries'
import RepeatNote from './RepeatNote'
import { Btn, Card } from './UI'

const IMAGE_ACCEPT = 'image/*,image/jpeg,image/png,image/webp,image/heic'
const FILE_ACCEPT = 'image/*,.pdf,application/pdf,image/jpeg,image/png,image/webp'

function isAllowedReceiptFile(file) {
  if (!file) return false
  const name = String(file.name || '').toLowerCase()
  const type = String(file.type || '').toLowerCase()
  return (
    type.startsWith('image/') ||
    type === 'application/pdf' ||
    /\.(png|jpe?g|webp|gif|heic|pdf)$/i.test(name)
  )
}

export default function ScanReceiptModal({ categories, paymentMethods, onAdd, onAddMany, onClose }) {
  const { activeSpaceId } = useSpace()
  const toast = useToast()
  const cameraInputRef = useRef(null)
  const fileInputRef = useRef(null)
  const [file, setFile] = useState(null)
  const [previewUrl, setPreviewUrl] = useState(null)
  const [scanning, setScanning] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState(null)
  const [scanNotes, setScanNotes] = useState('')
  const [scanResult, setScanResult] = useState(null) // { source, amountFound }
  const [scanFailed, setScanFailed] = useState(false)
  const [error, setError] = useState('')
  const [items, setItems] = useState([]) // [{ description, amount, category }]
  const [byItem, setByItem] = useState(false) // save each item as its own expense
  const [keepRest, setKeepRest] = useState(true) // also save what the items don't cover (tax, unread lines)

  useEffect(() => {
    if (!file?.type?.startsWith('image/')) {
      setPreviewUrl(null)
      return undefined
    }
    const url = URL.createObjectURL(file)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  const setField = (key, value) => setForm((f) => ({ ...f, [key]: value }))
  const memory = useCategoryMemory()
  const suggest = (name) => suggestCategory(name, { categories, memory })
  const setItem = (index, key, value) =>
    setItems((list) =>
      list.map((item, i) => {
        if (i !== index) return item
        if (key === 'category') return { ...item, category: value, categoryTouched: true }
        if (key === 'description' && !item.categoryTouched) {
          const tip = suggest(value)
          return { ...item, description: value, category: tip?.category || item.category, suggested: tip?.reason || null }
        }
        return { ...item, [key]: value }
      }),
    )
  const removeItem = (index) => setItems((list) => list.filter((_, i) => i !== index))
  const addItem = () => {
    setItems((list) => [...list, { description: '', amount: '', category: form?.category || categories[0] || '' }])
    setByItem(true)
  }

  const itemsTotal = items.reduce((s, i) => s + (Number(i.amount) || 0), 0)
  const receiptTotal = Number(form?.amount) || 0
  const rest = receiptTotal - itemsTotal

  // Typed in already, scanned before, or added from a message or statement?
  const recorded = useRecordedEntries([form?.date])
  const repeat = form
    ? findRepeat(
        {
          date: form.date,
          amounts: byItem ? [receiptTotal, itemsTotal] : [receiptTotal],
          text: [form.description, ...items.map((i) => i.description)].join(' '),
          category: form.category,
        },
        recorded,
      )
    : null
  // The expense is saved by now, so the form closes: saving again would log it twice.
  const receiptFailed = (err) =>
    toast({ tone: 'error', message: `Saved, but the receipt photo didn't upload. Attach it from the list. ${err.message || ''}`.trim() })

  const handleFile = (next) => {
    if (next && !isAllowedReceiptFile(next)) {
      setError('Upload a photo (JPG, PNG, WEBP) or a PDF receipt.')
      return
    }
    setFile(next)
    setForm(null)
    setScanNotes('')
    setScanResult(null)
    setScanFailed(false)
    setError('')
    setItems([])
    setByItem(false)
  }

  /** withAi: false = free, on this device; true = Claude (paid, daily limit). */
  const handleScan = async (withAi = false) => {
    if (!file) {
      setError('Take a photo or upload a receipt photo/PDF first.')
      return
    }
    setScanning(withAi ? 'ai' : 'device')
    setError('')
    try {
      const result = await (withAi ? scanReceiptWithAi : scanReceipt)(file, { categories, paymentMethods })
      setForm({
        date: result.date,
        category: result.category,
        description: result.description,
        amount: result.amount,
        payment_method: result.payment_method,
      })
      const next = withAi ? itemsAfterAiScan(result, items) : { items: result.items || [], note: '' }
      // How you filed the same item before beats the scanner's keyword guess.
      setItems(
        next.items.map((item) => {
          if (item.categoryTouched) return item
          const tip = suggest(item.description)
          return tip?.reason === 'history' ? { ...item, category: tip.category, suggested: 'history' } : item
        }),
      )
      setByItem(next.items.length > 0)
      setKeepRest(true)
      setScanNotes([next.note, result.notes].filter(Boolean).join(' '))
      setScanResult({ source: result.source, amountFound: result.amountFound })
      setScanFailed(false)
    } catch (e) {
      setError(e?.message || 'Could not read receipt.')
      if (!withAi) setScanFailed(true)
    } finally {
      setScanning(false)
    }
  }

  const aiButton = (label) => (
    <Btn variant="ghost" onClick={() => void handleScan(true)} disabled={Boolean(scanning) || saving} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <Sparkles size={14} /> {scanning === 'ai' ? 'Reading with AI…' : label}
    </Btn>
  )

  /** Each item becomes its own expense, so reports show what was actually bought. */
  const handleSaveItems = async () => {
    const shop = form.description?.trim()
    if (!items.length) {
      setError('Add at least one item, or switch to one total.')
      return
    }
    const bad = items.findIndex((i) => !i.description?.trim() || !(Number(i.amount) > 0))
    if (bad >= 0) {
      setError(`Item ${bad + 1} needs a name and an amount.`)
      return
    }
    if (items.some((i) => !i.category) || (keepRest && rest >= 1 && !form.category)) {
      setError('Choose a category for everything, or add a new one.')
      return
    }
    const label = (name) => (shop ? `${name} · ${shop}` : name)
    const rows = items.map((i) => ({
      date: form.date,
      category: i.category,
      description: label(i.description.trim()),
      amount: Number(i.amount),
      payment_method: form.payment_method,
    }))
    if (keepRest && rest >= 1) {
      rows.push({
        date: form.date,
        category: form.category,
        description: label('Other on receipt'),
        amount: Math.round(rest * 100) / 100,
        payment_method: form.payment_method,
      })
    }

    setSaving(true)
    setError('')
    const { data, error: addErr } = await onAddMany(rows)
    if (addErr) {
      setError(addErr.message || 'Could not save the items.')
      setSaving(false)
      return
    }
    const ids = (data || []).map((r) => r.id).filter(Boolean)
    if (file && ids.length) {
      try {
        const { path, name } = await uploadExpenseReceipt(file, ids[0])
        await attachReceiptToExpenses(ids, path, name)
      } catch (uploadErr) {
        receiptFailed(uploadErr)
      }
    }
    setSaving(false)
    onClose()
  }

  const handleSave = async () => {
    if (byItem && onAddMany) return handleSaveItems()
    if (!form?.amount || Number.isNaN(Number(form.amount))) {
      setError('Enter a valid amount.')
      return
    }
    if (!form.description?.trim()) {
      setError('Add a description.')
      return
    }
    if (!form.category) {
      setError('Choose a category, or add a new one.')
      return
    }
    setSaving(true)
    setError('')
    const { data, error: addErr } = await onAdd({
      date: form.date,
      category: form.category,
      description: form.description.trim(),
      amount: Number(form.amount),
      payment_method: form.payment_method,
    })
    if (addErr) {
      setError(addErr.message || 'Could not save expense.')
      setSaving(false)
      return
    }
    if (file && data?.id) {
      try {
        const { path, name } = await uploadExpenseReceipt(file, data.id)
        await attachReceiptToExpense(data.id, path, name)
      } catch (uploadErr) {
        receiptFailed(uploadErr)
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
      <Card className="modal-card" style={{ maxWidth: 480 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <span style={{ fontWeight: 700, fontSize: 16 }}>Scan receipt</span>
          <button type="button" onClick={onClose} style={{ background: 'none', color: 'var(--muted)', padding: 4 }}>
            <X size={18} />
          </button>
        </div>

        {!form ? (
          <>
            <p style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 12, lineHeight: 1.5 }}>
              Take a photo or upload a receipt photo/PDF. Earmark reads it on your phone, free and private, then you
              check the details before saving.
            </p>
            <div className="receipt-scan-actions">
              <button
                type="button"
                className="receipt-scan-btn"
                onClick={() => cameraInputRef.current?.click()}
                disabled={scanning}
              >
                <Camera size={18} />
                Take photo
              </button>
              <button
                type="button"
                className="receipt-scan-btn"
                onClick={() => fileInputRef.current?.click()}
                disabled={scanning}
              >
                <FileUp size={18} />
                Upload photo or PDF
              </button>
              <input
                ref={cameraInputRef}
                type="file"
                accept={IMAGE_ACCEPT}
                capture="environment"
                className="receipt-scan-input"
                onChange={(e) => {
                  handleFile(e.target.files?.[0] ?? null)
                  e.target.value = ''
                }}
              />
              <input
                ref={fileInputRef}
                type="file"
                accept={FILE_ACCEPT}
                className="receipt-scan-input"
                onChange={(e) => {
                  handleFile(e.target.files?.[0] ?? null)
                  e.target.value = ''
                }}
              />
            </div>
            {file && (
              <div className="receipt-scan-preview">
                {previewUrl ? (
                  <img src={previewUrl} alt="Receipt preview" />
                ) : (
                  <div className="receipt-scan-pdf">
                    <Paperclip size={16} /> {file.name}
                  </div>
                )}
              </div>
            )}
            {error && <div style={{ color: 'var(--red)', fontSize: 12, marginTop: 10 }}>{error}</div>}
            <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
              <Btn onClick={() => void handleScan()} disabled={Boolean(scanning) || !file}>
                {scanning === 'device' ? 'Reading receipt…' : 'Scan receipt'}
              </Btn>
              {scanFailed && file ? aiButton('Try with AI') : (
                <Btn variant="ghost" onClick={onClose} disabled={Boolean(scanning)}>
                  Cancel
                </Btn>
              )}
            </div>
          </>
        ) : (
          <>
            {scanNotes && (
              <p style={{ fontSize: 12, color: scanResult?.amountFound === false ? 'var(--amber)' : 'var(--muted)', marginBottom: 12, lineHeight: 1.45 }}>
                {scanNotes}
              </p>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {field('Date', <input type="date" value={form.date} onChange={(e) => setField('date', e.target.value)} />)}
              {field(
                byItem ? 'Shop' : 'Description',
                <input
                  value={form.description}
                  onChange={(e) => setField('description', e.target.value)}
                  placeholder="Merchant or note"
                />,
              )}
              {items.length > 0 && (
                <div className="receipt-mode" role="group" aria-label="How to save this receipt">
                  <button type="button" className={byItem ? 'active' : ''} onClick={() => setByItem(true)}>
                    Each item ({items.length})
                  </button>
                  <button type="button" className={!byItem ? 'active' : ''} onClick={() => setByItem(false)}>
                    One total
                  </button>
                </div>
              )}
              {byItem ? (
                <div className="receipt-items">
                  {items.map((item, i) => (
                    <div className="receipt-item" key={i}>
                      <input
                        className="receipt-item-name"
                        value={item.description}
                        onChange={(e) => setItem(i, 'description', e.target.value)}
                        placeholder="Item"
                        aria-label={`Item ${i + 1} name`}
                      />
                      <input
                        className="receipt-item-amount"
                        type="number"
                        inputMode="decimal"
                        value={item.amount}
                        onChange={(e) => setItem(i, 'amount', e.target.value)}
                        placeholder="0"
                        aria-label={`Item ${i + 1} amount`}
                      />
                      <CategorySelect
                        className="receipt-item-category"
                        title={item.suggested === 'history' ? 'Suggested from how you filed this before' : undefined}
                        value={item.category}
                        categories={categories}
                        spaceId={activeSpaceId}
                        onChange={(c) => setItem(i, 'category', c)}
                        aria-label={`Item ${i + 1} category`}
                      />
                      <button
                        type="button"
                        className="receipt-item-remove"
                        onClick={() => removeItem(i)}
                        title="Remove item"
                        aria-label={`Remove item ${i + 1}`}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                  <button type="button" className="receipt-item-add" onClick={addItem}>
                    <Plus size={14} /> Add item
                  </button>
                  {field(
                    'Receipt total (UGX)',
                    <input type="number" value={form.amount} onChange={(e) => setField('amount', e.target.value)} placeholder="0" />,
                  )}
                  <div className="receipt-items-sum">
                    Items add up to <strong>UGX {fmt(itemsTotal)}</strong>
                    {receiptTotal > 0 && Math.abs(rest) >= 1 && (
                      rest > 0 ? (
                        <label className="receipt-items-rest">
                          <input type="checkbox" checked={keepRest} onChange={(e) => setKeepRest(e.target.checked)} />
                          Also save the other UGX {fmt(rest)} (tax or lines not read) as “Other on receipt” in {form.category}
                        </label>
                      ) : (
                        <span style={{ color: 'var(--amber)' }}>
                          {' '}· UGX {fmt(-rest)} more than the receipt total. Check the amounts.
                        </span>
                      )
                    )}
                  </div>
                  {rest > 0 &&
                    keepRest &&
                    field(
                      'Category for the rest',
                      <CategorySelect value={form.category} categories={categories} spaceId={activeSpaceId} onChange={(c) => setField('category', c)} />,
                    )}
                </div>
              ) : (
                <>
                  {field(
                    'Category',
                    <CategorySelect value={form.category} categories={categories} spaceId={activeSpaceId} onChange={(c) => setField('category', c)} />,
                  )}
                  {field(
                    'Amount (UGX)',
                    <input
                      type="number"
                      value={form.amount}
                      onChange={(e) => setField('amount', e.target.value)}
                      placeholder="0"
                    />,
                  )}
                  {onAddMany && (
                    <button type="button" className="receipt-item-add" onClick={addItem}>
                      <Plus size={14} /> Split into items
                    </button>
                  )}
                </>
              )}
              {field(
                'Payment method',
                <select value={form.payment_method} onChange={(e) => setField('payment_method', e.target.value)}>
                  {paymentMethods.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>,
              )}
            </div>
            {repeat && (
              <div style={{ marginTop: 14 }}>
                <RepeatNote entry={repeat}>
                  <button type="button" onClick={onClose} disabled={saving}>Don&apos;t add it</button>
                </RepeatNote>
              </div>
            )}
            {error && <div style={{ color: 'var(--red)', fontSize: 12, marginTop: 10 }}>{error}</div>}
            <div style={{ display: 'flex', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
              <Btn onClick={() => void handleSave()} disabled={saving}>
                {saving ? 'Saving…' : repeat ? 'Save it anyway' : byItem ? `Save ${items.length + (keepRest && rest >= 1 ? 1 : 0)} expenses` : 'Save expense'}
              </Btn>
              <Btn variant="ghost" onClick={() => setForm(null)} disabled={saving || Boolean(scanning)}>
                Scan again
              </Btn>
              {scanResult?.source !== 'ai' && aiButton(scanResult?.amountFound === false ? 'Try with AI' : 'Not right? Read with AI')}
            </div>
          </>
        )}
      </Card>
    </div>
  )
}
