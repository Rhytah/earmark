import { useEffect, useMemo, useState } from 'react'
import { X, ClipboardPaste, MessageSquareText, Smartphone } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { fmt } from '../lib/constants'
import { incomeSourceOptions } from '../lib/income'
import { useAppSettings } from '../context/useAppSettings'
import { useToast } from '../context/toastContext'
import { describeSmsTx, parseInboxMessages, parseSmsMessages, smsDefaults } from '../lib/smsTransactions'
import { SmsInbox, canReadSmsInbox } from '../lib/native'
import { Card, Btn } from './UI'

const KIND_LABEL = { expense: 'Expense', income: 'Income', skip: "Don't import" }

function initialRow(tx, i, opts) {
  const d = smsDefaults(tx, opts)
  // Withdrawals move your own money into cash, so they are not spending by default.
  const kind = tx.kind === 'transfer' ? 'skip' : tx.kind
  return {
    id: i,
    tx,
    kind,
    include: kind !== 'skip',
    date: tx.date,
    amount: tx.amount ?? '',
    description: describeSmsTx(tx),
    category: d.category,
    source: d.source,
    payment_method: d.payment_method,
  }
}

function safeRef(ref) {
  return String(ref || '').replace(/[^A-Za-z0-9]/g, '')
}

/** Refs that already appear in saved expense or income descriptions. */
async function findExistingRefs(refs) {
  const clean = [...new Set(refs.map(safeRef).filter((r) => r.length >= 5))].slice(0, 80)
  if (!clean.length) return new Set()
  const filter = clean.map((r) => `description.ilike."%${r}%"`).join(',')
  const [exp, inc] = await Promise.all([
    supabase.from('expenses').select('description').or(filter).limit(500),
    supabase.from('income_entries').select('description').or(filter).limit(500),
  ])
  const text = [...(exp.data || []), ...(inc.data || [])].map((r) => r.description || '').join('\n')
  return new Set(clean.filter((r) => text.includes(r)))
}

export default function SmsImportModal({ onClose, onImported }) {
  const { settings } = useAppSettings()
  const toast = useToast()
  const categories = useMemo(() => settings.budget.map((b) => b.category), [settings.budget])
  const paymentMethods = useMemo(
    () => (settings.payment_methods?.length ? settings.payment_methods : ['Mobile money', 'Bank transfer', 'Cash']),
    [settings.payment_methods],
  )
  const incomeSources = useMemo(() => incomeSourceOptions(settings), [settings])

  const [text, setText] = useState('')
  const [rows, setRows] = useState([])
  const [includeFees, setIncludeFees] = useState(true)
  const [existing, setExisting] = useState(new Set())
  const [busy, setBusy] = useState(false)
  const [errMsg, setErrMsg] = useState('')
  const canReadClipboard = typeof navigator !== 'undefined' && Boolean(navigator.clipboard?.readText)

  const [inboxDays, setInboxDays] = useState(30)
  const [readingInbox, setReadingInbox] = useState(false)

  const readFromPhone = async () => {
    setErrMsg('')
    setReadingInbox(true)
    try {
      const since = Date.now() - inboxDays * 24 * 60 * 60 * 1000
      const { messages } = await SmsInbox.read({ since, limit: 1000 })
      const opts = { categories, paymentMethods, incomeSources }
      const txs = parseInboxMessages(messages).filter((tx) => tx.kind !== 'skip')
      setText('')
      setRows(txs.map((tx, i) => initialRow(tx, i, opts)))
      if (!txs.length) setErrMsg(`No mobile money or bank transactions found in the last ${inboxDays} days.`)
    } catch (e) {
      setErrMsg(
        e?.code === 'PERMISSION_DENIED'
          ? 'Earmark needs permission to read SMS. You can allow it in Settings › Apps › Earmark › Permissions, or paste messages instead.'
          : e?.message || "Couldn't read your messages.",
      )
    } finally {
      setReadingInbox(false)
    }
  }

  const applyText = (next) => {
    setText(next)
    const opts = { categories, paymentMethods, incomeSources }
    setRows(next.trim() ? parseSmsMessages(next).map((tx, i) => initialRow(tx, i, opts)) : [])
  }

  useEffect(() => {
    const refs = rows.map((r) => r.tx.ref).filter(Boolean)
    if (!refs.length) return undefined
    let cancelled = false
    const t = setTimeout(() => {
      findExistingRefs(refs)
        .then((found) => {
          if (cancelled) return
          setExisting(found)
          if (found.size) {
            setRows((prev) => prev.map((r) => (found.has(safeRef(r.tx.ref)) ? { ...r, include: false } : r)))
          }
        })
        .catch(() => {})
    }, 400)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
    // Only when the set of refs changes, not on every edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows.map((r) => r.tx.ref).join('|')])

  const update = (id, patch) => setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)))

  const amountFor = (r) => {
    const base = Number(String(r.amount).replace(/,/g, '')) || 0
    return r.kind === 'expense' && includeFees ? base + (r.tx.fee || 0) : base
  }

  const chosen = rows.filter((r) => r.include && r.kind !== 'skip' && amountFor(r) > 0 && r.date)
  const expenseRows = chosen.filter((r) => r.kind === 'expense')
  const incomeRows = chosen.filter((r) => r.kind === 'income')
  const spent = expenseRows.reduce((s, r) => s + amountFor(r), 0)
  const received = incomeRows.reduce((s, r) => s + amountFor(r), 0)

  const pasteFromClipboard = async () => {
    try {
      const clip = await navigator.clipboard.readText()
      if (clip?.trim()) applyText(text.trim() ? `${text.trim()}\n\n${clip.trim()}` : clip.trim())
    } catch {
      setErrMsg('Your browser blocked clipboard access. Long-press the box and choose Paste instead.')
    }
  }

  const handleImport = async () => {
    if (!chosen.length) return
    setBusy(true)
    setErrMsg('')
    const expenses = expenseRows.map((r) => ({
      date: r.date,
      category: r.category || categories[0],
      description: r.description.trim().slice(0, 1000),
      amount: amountFor(r),
      payment_method: r.payment_method,
      source: 'manual',
    }))
    const income = incomeRows.map((r) => ({
      date: r.date,
      source: r.source || 'Other',
      description: r.description.trim().slice(0, 1000),
      amount: amountFor(r),
      payment_method: r.payment_method,
    }))

    const results = await Promise.all([
      expenses.length ? supabase.from('expenses').insert(expenses) : { error: null },
      income.length ? supabase.from('income_entries').insert(income) : { error: null },
    ])
    setBusy(false)
    const [expRes, incRes] = results
    if (expRes.error || incRes.error) {
      const parts = []
      if (expRes.error) parts.push(`expenses: ${expRes.error.message}`)
      else if (expenses.length) parts.push(`${expenses.length} expense(s) were saved`)
      if (incRes.error) parts.push(`income: ${incRes.error.message}`)
      else if (income.length) parts.push(`${income.length} income entr${income.length === 1 ? 'y was' : 'ies were'} saved`)
      setErrMsg(`Some rows didn't save — ${parts.join('; ')}.`)
      if (!expRes.error && expenses.length) window.dispatchEvent(new CustomEvent('earmark:expenses-synced'))
      if (!incRes.error && income.length) window.dispatchEvent(new CustomEvent('earmark:income-changed'))
      return
    }
    if (expenses.length) window.dispatchEvent(new CustomEvent('earmark:expenses-synced'))
    if (income.length) window.dispatchEvent(new CustomEvent('earmark:income-changed'))
    const bits = []
    if (expenses.length) bits.push(`${expenses.length} expense${expenses.length === 1 ? '' : 's'}`)
    if (income.length) bits.push(`${income.length} income entr${income.length === 1 ? 'y' : 'ies'}`)
    toast(`Imported ${bits.join(' and ')} from messages`)
    onImported?.()
    onClose()
  }

  const recognised = rows.filter((r) => r.tx.kind !== 'skip').length

  return (
    <div className="modal-backdrop" role="presentation">
      <Card className="modal-card sms-import" style={{ maxWidth: 640 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
          <span style={{ fontWeight: 700, fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
            <MessageSquareText size={18} /> Import from messages
          </span>
          <button type="button" onClick={onClose} aria-label="Close" style={{ background: 'none', color: 'var(--muted)', padding: 4 }}>
            <X size={18} />
          </button>
        </div>

        {canReadSmsInbox && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
            <Btn onClick={() => void readFromPhone()} disabled={readingInbox} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Smartphone size={15} /> {readingInbox ? 'Reading…' : 'Read from phone'}
            </Btn>
            <select value={inboxDays} onChange={(e) => setInboxDays(Number(e.target.value))} style={{ width: 'auto', fontSize: 12 }} aria-label="How far back">
              <option value={7}>Last 7 days</option>
              <option value={30}>Last 30 days</option>
              <option value={90}>Last 3 months</option>
            </select>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>Only money messages are read. Or paste below.</span>
          </div>
        )}

        <p style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 10, lineHeight: 1.5 }}>
          Copy MTN MoMo, Airtel Money or bank SMS from your phone and paste them below. You can paste
          several at once. Earmark reads them on this device, and nothing is saved until you press Import.
        </p>

        <textarea
          value={text}
          onChange={(e) => applyText(e.target.value)}
          placeholder={"e.g. You have received UGX 250,000 from JOHN DOE on 20/11/2026…\n\nYou have sent UGX 50,000 to JANE…"}
          rows={6}
          style={{ minHeight: 120, resize: 'vertical', fontSize: 12 }}
        />
        <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
          {canReadClipboard && (
            <Btn variant="ghost" size="sm" onClick={() => void pasteFromClipboard()} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <ClipboardPaste size={14} /> {text.trim() ? 'Paste another' : 'Paste'}
            </Btn>
          )}
          {text && (
            <Btn variant="ghost" size="sm" onClick={() => applyText('')}>
              Clear
            </Btn>
          )}
        </div>

        {rows.length > 0 && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, margin: '14px 0 8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: 13, color: 'var(--muted)' }}>
                {rows.length} message{rows.length === 1 ? '' : 's'} · {recognised} transaction{recognised === 1 ? '' : 's'} found
              </span>
              <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <input type="checkbox" checked={includeFees} onChange={(e) => setIncludeFees(e.target.checked)} style={{ width: 'auto' }} />
                Add fees &amp; tax to expenses
              </label>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {rows.map((r) => {
                const dup = r.tx.ref && existing.has(safeRef(r.tx.ref))
                const muted = !r.include || r.kind === 'skip'
                return (
                  <div
                    key={r.id}
                    style={{
                      border: '1px solid var(--border2)',
                      borderRadius: 'var(--radius-sm)',
                      padding: 10,
                      background: 'var(--surface2)',
                      opacity: muted ? 0.6 : 1,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <input
                        type="checkbox"
                        checked={r.include && r.kind !== 'skip'}
                        disabled={r.kind === 'skip'}
                        onChange={(e) => update(r.id, { include: e.target.checked })}
                        aria-label="Import this transaction"
                        style={{ width: 'auto' }}
                      />
                      <select
                        value={r.kind}
                        onChange={(e) => update(r.id, { kind: e.target.value, include: e.target.value !== 'skip' })}
                        style={{ width: 'auto', fontSize: 12, padding: '4px 6px' }}
                        aria-label="Type"
                      >
                        {Object.entries(KIND_LABEL).map(([k, label]) => (
                          <option key={k} value={k}>{label}</option>
                        ))}
                      </select>
                      <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                        {r.tx.label}
                        {r.tx.provider ? ` · ${r.tx.provider}` : ''}
                      </span>
                      <span
                        style={{
                          marginLeft: 'auto',
                          fontWeight: 700,
                          fontSize: 14,
                          color: r.kind === 'income' ? 'var(--green)' : r.kind === 'expense' ? 'var(--text)' : 'var(--muted)',
                        }}
                      >
                        {amountFor(r) > 0 && `${r.kind === 'income' ? '+' : r.kind === 'expense' ? '−' : ''}UGX ${fmt(amountFor(r))}`}
                      </span>
                    </div>

                    {r.kind === 'skip' && r.tx.skipReason && (
                      <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 6 }}>{r.tx.skipReason}</div>
                    )}
                    {r.tx.kind === 'transfer' && r.kind === 'skip' && (
                      <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 6 }}>
                        Cash withdrawal: moving your own money, so it isn&apos;t counted as spending. Switch it to Expense if
                        you don&apos;t log cash spending separately.
                      </div>
                    )}
                    {dup && (
                      <div style={{ fontSize: 11, color: 'var(--amber)', marginTop: 6 }}>
                        Already in Earmark (Ref {r.tx.ref}). Unticked so it isn&apos;t added twice.
                      </div>
                    )}
                    {r.tx.dateGuessed && r.kind !== 'skip' && (
                      <div style={{ fontSize: 11, color: 'var(--amber)', marginTop: 6 }}>No date in the message. Using today, so please check it.</div>
                    )}

                    {r.kind !== 'skip' && (
                      <div className="sms-import-fields">
                        <input type="date" value={r.date} onChange={(e) => update(r.id, { date: e.target.value })} aria-label="Date" />
                        <input
                          inputMode="decimal"
                          value={r.amount}
                          onChange={(e) => update(r.id, { amount: e.target.value })}
                          aria-label="Amount"
                          placeholder="Amount"
                        />
                        {r.kind === 'expense' ? (
                          <select value={r.category} onChange={(e) => update(r.id, { category: e.target.value })} aria-label="Category">
                            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                          </select>
                        ) : (
                          <select value={r.source} onChange={(e) => update(r.id, { source: e.target.value })} aria-label="Income source">
                            {incomeSources.map((s) => <option key={s} value={s}>{s}</option>)}
                          </select>
                        )}
                        <select value={r.payment_method} onChange={(e) => update(r.id, { payment_method: e.target.value })} aria-label="Payment method">
                          {[...new Set([...paymentMethods, r.payment_method])].map((m) => <option key={m} value={m}>{m}</option>)}
                        </select>
                        <input
                          className="sms-import-desc"
                          value={r.description}
                          onChange={(e) => update(r.id, { description: e.target.value })}
                          aria-label="Description"
                        />
                      </div>
                    )}
                    {r.kind === 'expense' && includeFees && r.tx.fee > 0 && (
                      <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>Includes UGX {fmt(r.tx.fee)} in fees</div>
                    )}

                    <details style={{ marginTop: 6 }}>
                      <summary style={{ fontSize: 11, color: 'var(--muted)', cursor: 'pointer' }}>Original message</summary>
                      <p style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4, wordBreak: 'break-word' }}>{r.tx.raw}</p>
                    </details>
                  </div>
                )
              })}
            </div>
          </>
        )}

        {errMsg && <div style={{ color: 'var(--red)', fontSize: 13, marginTop: 10 }}>{errMsg}</div>}

        <div style={{ display: 'flex', gap: 10, marginTop: 14, alignItems: 'center', flexWrap: 'wrap' }}>
          <Btn onClick={() => void handleImport()} disabled={busy || !chosen.length}>
            {busy ? 'Importing…' : `Import ${chosen.length}`}
          </Btn>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Btn>
          {chosen.length > 0 && (
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>
              {expenseRows.length > 0 && <>−UGX {fmt(spent)} spent</>}
              {expenseRows.length > 0 && incomeRows.length > 0 && ' · '}
              {incomeRows.length > 0 && <span style={{ color: 'var(--green)' }}>+UGX {fmt(received)} in</span>}
            </span>
          )}
        </div>
      </Card>
    </div>
  )
}
