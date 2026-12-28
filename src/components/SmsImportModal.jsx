import { useEffect, useMemo, useState } from 'react'
import { X, ClipboardPaste, MessageSquareText } from 'lucide-react'
import { fmt } from '../lib/constants'
import { incomeSourceOptions } from '../lib/income'
import { useAppSettings } from '../context/useAppSettings'
import { useSpace } from '../context/useSpace'
import { useToast } from '../context/toastContext'
import { parseInboxMessages, parseSmsMessages } from '../lib/smsTransactions'
import CategorySelect from './CategorySelect'
import { useCategoryMemory } from '../lib/categorySuggest'
import { INVESTMENT_KINDS, buildDraft as initialRow, draftAmount, findExistingRefs, safeRef, saveDrafts } from '../lib/smsImport'
import { canReadSmsInbox, isNativeApp } from '../lib/native'
import AutoImportSettings from './AutoImportSettings'
import SmsAutomationSettings from './SmsAutomationSettings'
import SmsSenderPicker from './SmsSenderPicker'
import { draftItem, findRepeats, repeatText } from '../lib/repeats'
import { useRecordedEntries } from '../lib/useRecordedEntries'
import { Card, Btn } from './UI'

// Android website: once added to the home screen, Earmark shows up in the share sheet.
const isAndroidWeb = !isNativeApp && typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)
const isInstalledWeb = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(display-mode: standalone)').matches)

const KIND_LABEL = { expense: 'Expense', income: 'Income', investment: 'Investment', skip: "Don't import" }

export default function SmsImportModal({ onClose, onImported }) {
  const { settings } = useAppSettings()
  const { activeSpaceId } = useSpace()
  const ownAccounts = settings.sms_automation?.own_accounts ?? []
  const toast = useToast()
  const categories = useMemo(() => settings.budget.map((b) => b.category), [settings.budget])
  const paymentMethods = useMemo(
    () => (settings.payment_methods?.length ? settings.payment_methods : ['Mobile money', 'Bank transfer', 'Cash']),
    [settings.payment_methods],
  )
  const incomeSources = useMemo(() => incomeSourceOptions(settings), [settings])
  const memory = useCategoryMemory()

  const [text, setText] = useState('')
  const [rows, setRows] = useState([])
  const [includeFees, setIncludeFees] = useState(true)
  const [existing, setExisting] = useState(new Set())
  const [busy, setBusy] = useState(false)
  const [errMsg, setErrMsg] = useState('')
  const canReadClipboard = typeof navigator !== 'undefined' && Boolean(navigator.clipboard?.readText)

  const showPhoneMessages = (messages, { days }) => {
    const opts = { categories, paymentMethods, incomeSources, memory, investmentsCategory: settings.investments_category }
    const txs = parseInboxMessages(messages, { ownAccounts }).filter((tx) => tx.kind !== 'skip')
    setText('')
    setRows(txs.map((tx, i) => initialRow(tx, i, opts)))
    if (!txs.length) setErrMsg(`No transactions found from those senders in the last ${days} days.`)
  }

  const applyText = (next) => {
    setText(next)
    const opts = { categories, paymentMethods, incomeSources, memory, investmentsCategory: settings.investments_category }
    setRows(next.trim() ? parseSmsMessages(next, { ownAccounts }).map((tx, i) => initialRow(tx, i, opts)) : [])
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

  // Typed in, scanned or added from a statement already? Left out unless you tick it yourself.
  const recorded = useRecordedEntries(rows.map((r) => r.date))
  const repeats = useMemo(() => findRepeats(rows.map(draftItem).filter(Boolean), recorded), [rows, recorded])
  const included = (r) => r.kind !== 'skip' && r.include && (!repeats.has(r.id) || Boolean(r.ticked))

  const amountFor = (r) => draftAmount(r, includeFees)

  const chosen = rows.filter((r) => included(r) && amountFor(r) > 0 && r.date)
  const expenseRows = chosen.filter((r) => r.kind === 'expense')
  const incomeRows = chosen.filter((r) => r.kind === 'income')
  const investmentRows = chosen.filter((r) => r.kind === 'investment')
  const invested = investmentRows.reduce((s, r) => s + amountFor(r), 0)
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
    const res = await saveDrafts(chosen, { includeFees, fallbackCategory: categories[0], sharedProfileId: activeSpaceId })
    setBusy(false)
    const bits = []
    if (res.expenses) bits.push(`${res.expenses} expense${res.expenses === 1 ? '' : 's'}`)
    if (res.income) bits.push(`${res.income} income entr${res.income === 1 ? 'y' : 'ies'}`)
    if (res.investments) bits.push(`${res.investments} investment${res.investments === 1 ? '' : 's'}`)
    if (res.error) {
      setErrMsg(`Some rows didn't save${bits.length ? ` (${bits.join(' and ')} did)` : ''}: ${res.error.message}`)
      return
    }
    toast(`Imported ${bits.join(' and ')} from messages`)
    onImported?.()
    onClose()
  }

  const recognised = rows.filter((r) => r.tx.kind !== 'skip').length

  const pasteBox = (
    <>
      <p style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 10, lineHeight: 1.5 }}>
        Copy MTN MoMo, Airtel Money or bank SMS from your phone and paste them below. You can paste
        several at once. Earmark reads them on this device, and nothing is saved until you press Import.
      </p>
      {isAndroidWeb && (
        <p style={{ fontSize: 12, color: 'var(--muted)', margin: '-4px 0 10px', lineHeight: 1.5 }}>
          {isInstalledWeb ? 'Tip: ' : (
            <>Tip: add Earmark to your home screen (browser menu › <strong>Add to Home screen</strong>). Then </>
          )}
          {isInstalledWeb ? 'share' : 'you can share'} a message straight to Earmark: long-press the SMS ›{' '}
          <strong>Share</strong> › <strong>Earmark</strong>.
        </p>
      )}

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
    </>
  )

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

        <AutoImportSettings />

        <details className="sms-paste-fallback" style={{ marginBottom: 12 }}>
          <summary>Your accounts &amp; automatic adding</summary>
          <div style={{ marginTop: 10 }}>
            <SmsAutomationSettings />
          </div>
        </details>

        {canReadSmsInbox && <SmsSenderPicker onMessages={showPhoneMessages} onError={setErrMsg} />}

        {canReadSmsInbox ? (
          <details className="sms-paste-fallback">
            <summary>Or paste messages instead</summary>
            {pasteBox}
          </details>
        ) : (
          pasteBox
        )}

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
                const muted = !included(r)
                const repeat = !dup && repeats.get(r.id)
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
                        checked={included(r)}
                        disabled={r.kind === 'skip'}
                        onChange={(e) => update(r.id, { include: e.target.checked, ticked: e.target.checked })}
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
                          color: r.kind === 'income' ? 'var(--green)' : r.kind === 'expense' ? 'var(--text)' : r.kind === 'investment' ? 'var(--accent)' : 'var(--muted)',
                        }}
                      >
                        {amountFor(r) > 0 && `${r.kind === 'income' ? '+' : r.kind === 'expense' ? '−' : ''}UGX ${fmt(amountFor(r))}`}
                      </span>
                    </div>

                    {r.kind === 'investment' && r.investment?.suggested && (
                      <div className="route-note">
                        Looks like an investment in {r.investment.asset}, so it goes to Investments, not spending. Change the
                        type if that&apos;s wrong.
                      </div>
                    )}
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
                    {repeat && (
                      <div style={{ fontSize: 11, color: 'var(--amber)', marginTop: 6 }}>
                        {repeatText(repeat)} Tick it if this is different money.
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
                        {r.kind === 'investment' ? (
                          <>
                            <input
                              value={r.investment?.asset ?? ''}
                              onChange={(e) => update(r.id, { investment: { ...r.investment, asset: e.target.value } })}
                              aria-label="Investment"
                              placeholder="Which investment"
                            />
                            <select
                              value={r.investment?.tx_type ?? 'deposit'}
                              onChange={(e) => update(r.id, { investment: { ...r.investment, tx_type: e.target.value } })}
                              aria-label="What happened"
                            >
                              {INVESTMENT_KINDS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                            </select>
                          </>
                        ) : r.kind === 'expense' ? (
                          <CategorySelect value={r.category} categories={categories} spaceId={activeSpaceId} onChange={(category) => update(r.id, { category })} aria-label="Category" />
                        ) : (
                          <select value={r.source} onChange={(e) => update(r.id, { source: e.target.value })} aria-label="Income source">
                            {incomeSources.map((s) => <option key={s} value={s}>{s}</option>)}
                          </select>
                        )}
                        {r.kind !== 'investment' && (
                          <select value={r.payment_method} onChange={(e) => update(r.id, { payment_method: e.target.value })} aria-label="Payment method">
                            {[...new Set([...paymentMethods, r.payment_method])].map((m) => <option key={m} value={m}>{m}</option>)}
                          </select>
                        )}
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
              {investmentRows.length > 0 && (expenseRows.length > 0 || incomeRows.length > 0) && ' · '}
              {investmentRows.length > 0 && <span style={{ color: 'var(--accent)' }}>UGX {fmt(invested)} to investments</span>}
            </span>
          )}
        </div>
      </Card>
    </div>
  )
}
