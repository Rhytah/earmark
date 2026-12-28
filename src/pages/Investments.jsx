import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Upload,
  Trash2,
  Sparkles,
  Plus,
  X,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  TrendingUp,
  TrendingDown,
  ArrowDownLeft,
  ArrowUpRight,
  FileText,
} from 'lucide-react'
import { useInsurancePolicies, useInvestmentsRange } from '../lib/hooks'
import {
  parseInvestmentStatementFile,
  parseInvestmentStatementInput,
} from '../lib/investmentStatements'
import { analyzeInsuranceDocuments, removeInsuranceDocs, savePolicyAnalyses, uploadInsuranceDocs } from '../lib/insuranceService'
import {
  formatActivityDate,
  identifyInvestmentProvider,
  monthFlows,
  portfolioView,
  TX_COLORS,
  TX_KIND_HINTS,
  TX_LABELS,
  TX_TYPES,
  investmentDelta,
} from '../lib/investmentsView'
import { fmt, getCurrentMonth } from '../lib/constants'
import { parseSmsMessage } from '../lib/smsTransactions'
import { routeSmsTx } from '../lib/entryRouter'
import { safeRef } from '../lib/smsImport'
import MisfiledExpenses from '../components/MisfiledExpenses'
import SetAsideSheet from '../components/SetAsideSheet'
import { useAppSettings } from '../context/useAppSettings'
import { isEmergencyTx } from '../lib/setAside'
import { policyName } from '../lib/insuranceNames'
import { Badge, Btn, Card, EmptyState, MetricCard, MonthPicker, SectionTitle, Spinner } from '../components/UI'
import { confirmAction } from '../lib/confirm'

const KIND_ORDER = ['deposit', 'buy', 'dividend', 'withdrawal', 'sell', 'fee']

/** Plain money in or out goes through Set aside; this form keeps what only an investment has. */
const SET_ASIDE_KINDS = ['deposit', 'withdrawal']

function UploadModal({ onClose, onImport }) {
  const [text, setText] = useState('')
  const [fileParsedRows, setFileParsedRows] = useState(null)
  const [fileParsedInvalid, setFileParsedInvalid] = useState([])
  const [fileName, setFileName] = useState('')
  const [dragOver, setDragOver] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [fileBusy, setFileBusy] = useState(false)
  const [showPaste, setShowPaste] = useState(false)

  const { valid, invalid } = useMemo(() => {
    if (!text.trim()) return { valid: [], invalid: [] }
    return parseInvestmentStatementInput(text)
  }, [text])

  const effectiveValid = fileParsedRows ?? valid
  const effectiveInvalid = fileParsedRows ? fileParsedInvalid : invalid

  const handleImport = async () => {
    if (!effectiveValid.length) return
    setBusy(true)
    setErr('')
    const { error } = await onImport(effectiveValid)
    setBusy(false)
    if (error) setErr(error.message ?? 'Could not import statement')
    else onClose()
  }

  const handleFile = async (file) => {
    if (!file) return
    setFileBusy(true)
    setErr('')
    setFileName(file.name || 'statement')
    try {
      const { valid: fileValid, invalid: fileInvalid } = await parseInvestmentStatementFile(file)
      if (!fileValid.length) {
        setErr(fileInvalid[0]?.reason || 'Could not parse this file.')
        setFileParsedRows([])
        setFileParsedInvalid(fileInvalid)
      } else {
        setFileParsedRows(fileValid)
        setFileParsedInvalid(fileInvalid)
      }
    } catch (e) {
      setErr(e?.message || 'Could not read this file.')
    } finally {
      setFileBusy(false)
    }
  }

  const onDrop = async (e) => {
    e.preventDefault()
    setDragOver(false)
    const file = e.dataTransfer?.files?.[0]
    if (file) await handleFile(file)
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <Card className="modal-card" style={{ maxWidth: 560 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <span style={{ fontWeight: 700, fontSize: 16 }}>Import statement</span>
          <button type="button" onClick={onClose} style={{ background: 'none', color: 'var(--muted)', padding: 4 }}>
            <X size={18} />
          </button>
        </div>

        <p style={{ fontSize: 13, color: 'var(--muted)', margin: '0 0 1rem', lineHeight: 1.5 }}>
          Drop a PDF or CSV from Sanlam, Prudential, or your broker. We extract deposits, interest, withdrawals, and
          balances automatically.
        </p>

        <div
          onDragOver={(e) => {
            e.preventDefault()
            setDragOver(true)
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => void onDrop(e)}
          style={{
            border: `2px dashed ${dragOver ? 'var(--accent)' : 'var(--border2)'}`,
            borderRadius: 'var(--radius)',
            padding: '1.75rem 1rem',
            marginBottom: 12,
            background: dragOver ? 'var(--accent-dim)' : 'var(--surface2)',
            textAlign: 'center',
          }}
        >
          <Upload size={28} style={{ color: 'var(--accent)', marginBottom: 8 }} />
          <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 4 }}>
            {fileBusy ? 'Reading file…' : 'Drag & drop your statement'}
          </div>
          <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 12 }}>
            {fileName ? `Selected: ${fileName}` : 'PDF, CSV, TXT, or TSV'}
          </div>
          <label style={{ display: 'inline-flex' }}>
            <input
              type="file"
              accept=".pdf,.csv,.txt,.tsv,text/csv,text/plain,application/pdf"
              onChange={(e) => void handleFile(e.target.files?.[0])}
              style={{ display: 'none' }}
            />
            <span className="ui-btn" style={{ cursor: 'pointer', fontSize: 13 }}>
              Choose file
            </span>
          </label>
        </div>

        <button
          type="button"
          onClick={() => setShowPaste((v) => !v)}
          style={{
            background: 'none',
            color: 'var(--muted)',
            fontSize: 12,
            fontWeight: 600,
            padding: '4px 0',
            marginBottom: showPaste ? 8 : 0,
          }}
        >
          {showPaste ? 'Hide' : 'Advanced: paste CSV instead'}
        </button>

        {showPaste && (
          <textarea
            rows={8}
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setFileParsedRows(null)
              setFileParsedInvalid([])
            }}
            placeholder="date, asset, type, amount, notes…"
            style={{ minHeight: 140, resize: 'vertical', fontFamily: 'ui-monospace, monospace', fontSize: 11, width: '100%' }}
          />
        )}

        {(effectiveValid.length > 0 || effectiveInvalid.length > 0) && (
          <div style={{ marginTop: 10, display: 'flex', gap: 14, fontSize: 13 }}>
            <span style={{ color: effectiveValid.length ? 'var(--green)' : 'var(--muted)' }}>
              {effectiveValid.length} transaction{effectiveValid.length === 1 ? '' : 's'} ready
            </span>
            {!!effectiveInvalid.length && (
              <span style={{ color: 'var(--amber)' }}>{effectiveInvalid.length} skipped</span>
            )}
          </div>
        )}

        {!!effectiveInvalid.length && (
          <ul style={{ marginTop: 8, maxHeight: 88, overflow: 'auto', color: 'var(--red)', fontSize: 12, paddingLeft: '1.1rem' }}>
            {effectiveInvalid.slice(0, 8).map((x) => (
              <li key={`${x.line}-${x.reason}`}>Line {x.line}: {x.reason}</li>
            ))}
          </ul>
        )}

        {err && <div style={{ color: 'var(--red)', marginTop: 8, fontSize: 12 }}>{err}</div>}

        <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
          <Btn onClick={() => void handleImport()} disabled={busy || fileBusy || !effectiveValid.length}>
            {busy ? 'Importing…' : `Import ${effectiveValid.length || ''}`}
          </Btn>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Btn>
        </div>
      </Card>
    </div>
  )
}

function AddTransactionModal({ onClose, onAdd, names = [], initialName = '' }) {
  const today = new Date().toISOString().slice(0, 10)
  const [form, setForm] = useState({
    date: today,
    asset: initialName,
    tx_type: 'dividend',
    amount: '',
    notes: '',
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [fromMessage, setFromMessage] = useState(null)

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))
  // A pasted message can still be a deposit or withdrawal.
  const kinds = KIND_ORDER.filter((id) => fromMessage?.ok || !SET_ASIDE_KINDS.includes(id))
    .map((id) => TX_TYPES.find((t) => t.id === id))
    .filter(Boolean)

  // Paste an SMS or email line: fill the form from it, and say so when it isn't an investment.
  const readMessage = (text) => {
    setMessage(text)
    if (!text.trim()) {
      setFromMessage(null)
      return
    }
    const tx = parseSmsMessage(text, { today })
    if (tx.kind === 'skip' || !tx.amount) {
      setFromMessage({ ok: false, note: tx.skipReason ? `Couldn't use it: ${tx.skipReason.toLowerCase()}.` : "Couldn't find an amount in that message." })
      return
    }
    const route = routeSmsTx(tx)
    const tx_type = route?.tx_type || (tx.kind === 'income' ? 'withdrawal' : 'deposit')
    setForm((f) => ({
      ...f,
      date: tx.date || f.date,
      amount: String(tx.amount),
      tx_type,
      asset: f.asset || route?.asset || tx.counterparty || '',
      notes: f.notes || tx.counterparty || '',
      ref: tx.ref || '',
    }))
    setFromMessage(
      route
        ? { ok: true, note: `Filled in from the message: ${TX_LABELS[tx_type].toLowerCase()} of UGX ${fmt(tx.amount)}${route.asset ? ` with ${route.asset}` : ''}.` }
        : {
            ok: true,
            warn: true,
            note: `Filled in UGX ${fmt(tx.amount)}${tx.counterparty ? ` (${tx.counterparty})` : ''}, but this doesn't look like an investment. If it was everyday ${tx.kind === 'income' ? 'income' : 'spending'}, log it on the ${tx.kind === 'income' ? 'Income' : 'Expenses'} page instead.`,
          },
    )
  }

  const handleSubmit = async (e) => {
    e?.preventDefault()
    const amount = Number(form.amount)
    if (!form.asset.trim()) {
      setError('Which investment or policy is this for?')
      return
    }
    if (!amount || amount <= 0) {
      setError('Enter an amount above zero')
      return
    }
    setSaving(true)
    setError('')
    const signed = ['buy', 'withdrawal', 'fee'].includes(form.tx_type) ? -Math.abs(amount) : Math.abs(amount)
    const { error: saveError } = await onAdd([
      {
        date: form.date,
        asset: form.asset.trim(),
        tx_type: form.tx_type,
        amount: signed,
        notes: form.notes.trim() || 'Manual entry',
        source: 'manual',
        trans_no: form.ref ? safeRef(form.ref).slice(0, 100) || null : null,
      },
    ])
    setSaving(false)
    if (saveError) setError(saveError.message ?? 'Could not save')
    else onClose()
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <Card className="modal-card" style={{ maxWidth: 460 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
          <span style={{ fontWeight: 700, fontSize: 16 }}>Add earnings, fees or trades</span>
          <button type="button" onClick={onClose} aria-label="Close" style={{ background: 'none', color: 'var(--muted)', padding: 4 }}>
            <X size={18} />
          </button>
        </div>
        <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <details className="inv-paste" open={Boolean(message)}>
            <summary>Paste a message instead</summary>
            <textarea
              rows={3}
              value={message}
              onChange={(e) => readMessage(e.target.value)}
              placeholder="e.g. You have sent UGX 200,000 to SANLAM INVESTMENTS…"
              aria-label="Message from your bank, mobile money or fund"
            />
            {fromMessage && (
              <span className={`inv-paste-note${fromMessage.ok ? (fromMessage.warn ? ' warn' : '') : ' bad'}`}>{fromMessage.note}</span>
            )}
          </details>

          <div className="inv-field">
            <span className="inv-field-label">What happened?</span>
            <div className="inv-kind-grid" role="radiogroup" aria-label="What happened">
              {kinds.map((k) => (
                <button
                  key={k.id}
                  type="button"
                  role="radio"
                  aria-checked={form.tx_type === k.id}
                  className={`inv-kind${form.tx_type === k.id ? ' active' : ''}`}
                  style={{ '--kind': TX_COLORS[k.id] }}
                  onClick={() => set('tx_type', k.id)}
                >
                  {k.label}
                </button>
              ))}
            </div>
            <span className="inv-field-hint">{TX_KIND_HINTS[form.tx_type]}</span>
          </div>

          <div className="inv-field">
            <label className="inv-field-label" htmlFor="inv-asset">Investment or policy</label>
            <input
              id="inv-asset"
              list="investment-names"
              placeholder="e.g. Sanlam Income Fund"
              value={form.asset}
              onChange={(e) => set('asset', e.target.value)}
            />
            <datalist id="investment-names">
              {names.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
            {names.length > 0 && !form.asset && (
              <div className="inv-name-chips">
                {names.slice(0, 4).map((n) => (
                  <button key={n} type="button" className="insights-chip" onClick={() => set('asset', n)}>
                    {n}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <label className="inv-field">
              <span className="inv-field-label">Amount (UGX)</span>
              <input type="number" inputMode="decimal" min={0} placeholder="0" value={form.amount} onChange={(e) => set('amount', e.target.value)} />
            </label>
            <label className="inv-field">
              <span className="inv-field-label">Date</span>
              <input type="date" value={form.date} onChange={(e) => set('date', e.target.value)} />
            </label>
          </div>

          <label className="inv-field">
            <span className="inv-field-label">Note (optional)</span>
            <input placeholder="e.g. Monthly premium" value={form.notes} onChange={(e) => set('notes', e.target.value)} />
          </label>

          {error && <div style={{ color: 'var(--red)', fontSize: 12 }}>{error}</div>}
          <Btn type="submit" disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </Btn>
        </form>
      </Card>
    </div>
  )
}

function InsuranceAnalyzerModal({ onClose, onSaved }) {
  const [files, setFiles] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)

  const handleAnalyze = async () => {
    if (!files.length) return
    setBusy(true)
    setError('')
    try {
      const data = await analyzeInsuranceDocuments(files)
      setResult(data)
    } catch (e) {
      setError(e?.message || 'AI analysis failed')
    } finally {
      setBusy(false)
    }
  }

  const handleSave = async () => {
    if (!result?.policies?.length) return
    setBusy(true)
    setError('')
    let uploaded = []
    try {
      uploaded = await uploadInsuranceDocs(files)
      await savePolicyAnalyses(result.policies, uploaded)
      onSaved()
      onClose()
    } catch (e) {
      await removeInsuranceDocs(uploaded)
      setError(e?.message || 'Could not save policies')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <Card className="modal-card" style={{ maxWidth: 560 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <span style={{ fontWeight: 700, fontSize: 16 }}>Analyze insurance documents</span>
          <button type="button" onClick={onClose} style={{ background: 'none', color: 'var(--muted)', padding: 4 }}>
            <X size={18} />
          </button>
        </div>
        <p style={{ fontSize: 13, color: 'var(--muted)', margin: '0 0 1rem', lineHeight: 1.5 }}>
          Upload policy statements or bonus certificates. AI extracts sum assured, bonuses, and policy numbers.
        </p>
        <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/*" multiple onChange={(e) => setFiles(Array.from(e.target.files || []))} />
        <div style={{ marginTop: 8, fontSize: 12, color: 'var(--muted)' }}>{files.length} file(s) selected</div>
        {result?.policies?.length > 0 && (
          <div
            style={{
              marginTop: 10,
              maxHeight: 180,
              overflow: 'auto',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-sm)',
              padding: 8,
            }}
          >
            {result.policies.map((p, i) => (
              <div key={`${p.policyNumber || p.insurer}-${i}`} style={{ padding: '6px 0', borderTop: i ? '1px solid var(--border)' : 'none' }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>
                  {p.insurer || 'Policy'} {p.policyNumber ? `(${p.policyNumber})` : ''}
                </div>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                  Sum assured: UGX {fmt(Number(p.sumAssured || 0))} · Bonuses: {(p.bonuses || []).length}
                </div>
              </div>
            ))}
          </div>
        )}
        {error && <div style={{ marginTop: 10, color: 'var(--red)', fontSize: 12 }}>{error}</div>}
        <div style={{ display: 'flex', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
          <Btn onClick={() => void handleAnalyze()} disabled={busy || !files.length}>
            {busy ? 'Working…' : 'Analyze'}
          </Btn>
          <Btn variant="success" onClick={() => void handleSave()} disabled={busy || !(result?.policies?.length > 0)}>
            Save policies
          </Btn>
          <Btn variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Btn>
        </div>
      </Card>
    </div>
  )
}

function ActivityRow({ tx, deleting, onDelete }) {
  const [open, setOpen] = useState(false)
  const signed = investmentDelta(tx)
  const color = signed >= 0 ? 'var(--green)' : 'var(--amber)'
  const prefix = signed >= 0 ? '+' : '−'
  const hasDetails =
    tx.deposit_amount != null ||
    tx.interest_amount != null ||
    tx.withdrawal_amount != null ||
    tx.withholding_tax_amount != null ||
    tx.balance_amount != null ||
    tx.trans_no

  return (
    <div style={{ padding: '12px 16px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div
          style={{
            width: 32,
            height: 32,
            borderRadius: 'var(--radius-sm)',
            background: `${TX_COLORS[tx.tx_type] || 'var(--accent)'}18`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          {signed >= 0 ? (
            <ArrowDownLeft size={15} style={{ color: TX_COLORS[tx.tx_type] || 'var(--green)' }} />
          ) : (
            <ArrowUpRight size={15} style={{ color: TX_COLORS[tx.tx_type] || 'var(--red)' }} />
          )}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 600, fontSize: 13 }}>{tx.description?.trim() || tx.asset}</span>
            <Badge color={TX_COLORS[tx.tx_type] || 'var(--muted)'}>{TX_LABELS[tx.tx_type] || tx.tx_type}</Badge>
            {tx.source === 'statement_upload' && (
              <Badge color="var(--accent)" bg="var(--accent-dim)">
                Statement
              </Badge>
            )}
          </div>
          <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
            {tx.asset}
            {tx.notes && tx.notes !== tx.description ? ` · ${tx.notes}` : ''}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <span style={{ fontWeight: 700, fontSize: 14, color }}>
            {prefix} UGX {fmt(Math.abs(signed))}
          </span>
          {hasDetails && (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              style={{ background: 'none', color: 'var(--muted)', padding: 4 }}
              aria-label={open ? 'Hide details' : 'Show details'}
            >
              {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
          )}
          <button
            type="button"
            onClick={async () => {
              const what = (TX_LABELS[tx.tx_type] || 'entry').toLowerCase()
              const ok = await confirmAction({
                title: `Delete this ${what}?`,
                message: `UGX ${fmt(Math.abs(signed))} on ${tx.asset || 'this investment'}.`,
                confirmLabel: 'Delete',
                danger: true,
              })
              if (ok) onDelete(tx.id)
            }}
            disabled={deleting === tx.id}
            aria-label="Delete"
            style={{ background: 'none', color: 'var(--muted)', padding: 4, opacity: deleting === tx.id ? 0.4 : 1 }}
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>
      {open && hasDetails && (
        <div
          style={{
            marginTop: 10,
            marginLeft: 42,
            padding: '8px 10px',
            background: 'var(--surface2)',
            borderRadius: 'var(--radius-sm)',
            fontSize: 11,
            color: 'var(--muted)',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
            gap: 8,
          }}
        >
          {tx.trans_no && <div>Ref: {tx.trans_no}</div>}
          {tx.deposit_amount != null && <div>Deposit: UGX {fmt(tx.deposit_amount)}</div>}
          {tx.interest_amount != null && <div>Interest: UGX {fmt(tx.interest_amount)}</div>}
          {tx.withdrawal_amount != null && <div>Withdrawal: UGX {fmt(tx.withdrawal_amount)}</div>}
          {tx.withholding_tax_amount != null && <div>Tax: UGX {fmt(tx.withholding_tax_amount)}</div>}
          {tx.balance_amount != null && <div>Balance: UGX {fmt(tx.balance_amount)}</div>}
        </div>
      )}
    </div>
  )
}

function shortDate(iso) {
  if (!iso) return ''
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00`)
  return d.toLocaleDateString('en-UG', { day: 'numeric', month: 'short', year: 'numeric' })
}

function Growth({ amount, pct, size = 13 }) {
  if (!amount) return <span style={{ color: 'var(--muted)', fontSize: size }}>No growth yet</span>
  const up = amount > 0
  const Icon = up ? TrendingUp : TrendingDown
  return (
    <span className="inv-growth" style={{ color: up ? 'var(--green)' : 'var(--red)', fontSize: size }}>
      <Icon size={size} aria-hidden />
      {up ? '+' : '−'}UGX {fmt(Math.abs(amount))}
      {pct != null && ` (${up ? '+' : '−'}${Math.abs(pct).toFixed(1)}%)`}
    </span>
  )
}

function GettingStarted({ onAdd, onImport }) {
  return (
    <Card className="inv-start">
      <div className="inv-start-icon" aria-hidden>📈</div>
      <h2>Track what you own</h2>
      <p>See what your savings and investments are worth and how much they have grown since you started.</p>
      <div className="inv-start-actions">
        <Btn onClick={onImport} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Upload size={15} /> Import a statement
        </Btn>
        <Btn variant="ghost" onClick={onAdd} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Plus size={15} /> Set money aside
        </Btn>
      </div>
      <p className="inv-start-hint">A statement from Sanlam, Prudential or your broker (PDF or CSV) fills in deposits, interest and your balance for you.</p>
    </Card>
  )
}

const SECTIONS = [
  ['portfolio', 'Portfolio'],
  ['activity', 'Activity'],
  ['insurance', 'Insurance'],
]

export default function Investments() {
  const [month, setMonth] = useState(getCurrentMonth())
  const [section, setSection] = useState('portfolio')
  const [selected, setSelected] = useState('all')
  const [showUpload, setShowUpload] = useState(false)
  const [addFor, setAddFor] = useState(null)
  const [showInsuranceAnalyzer, setShowInsuranceAnalyzer] = useState(false)
  const [deleting, setDeleting] = useState(null)

  // One all-time fetch: the portfolio needs every row, the activity tab slices a month.
  const { transactions: allTransactions, loading, addTransactionsBulk, deleteTransaction } = useInvestmentsRange(null, null)
  const { settings } = useAppSettings()
  const [sheet, setSheet] = useState(null) // null | { to?, out? }
  // The emergency fund lives on Goals; it isn't an investment that should grow.
  const transactions = useMemo(() => allTransactions.filter((t) => !isEmergencyTx(t, settings)), [allTransactions, settings])
  const hasEmergency = allTransactions.length > transactions.length
  const { policies: insurancePolicies, loading: insuranceLoading, refetch: refetchInsurance } = useInsurancePolicies()

  const portfolio = useMemo(() => portfolioView(transactions), [transactions])
  const names = useMemo(() => {
    const seen = new Map()
    for (const t of transactions) if (t.asset && !seen.has(t.asset.toLowerCase())) seen.set(t.asset.toLowerCase(), t.asset)
    return [...seen.values()]
  }, [transactions])

  const monthTransactions = useMemo(
    () => transactions.filter((t) => String(t.date).startsWith(month)),
    [transactions, month],
  )
  const activityTransactions = useMemo(
    () =>
      selected === 'all'
        ? monthTransactions
        : monthTransactions.filter((t) => identifyInvestmentProvider(t.asset) === selected),
    [monthTransactions, selected],
  )
  const flows = useMemo(() => monthFlows(activityTransactions), [activityTransactions])
  const monthHoldings = useMemo(
    () => [...new Set(monthTransactions.map((t) => identifyInvestmentProvider(t.asset)))],
    [monthTransactions],
  )

  const insuranceSummary = useMemo(() => {
    const totalSumAssured = insurancePolicies.reduce((s, p) => s + Number(p.sum_assured || 0), 0)
    const totalBonuses = insurancePolicies.reduce(
      (s, p) => s + (p.insurance_bonuses || []).reduce((b, x) => b + Number(x.amount || 0), 0),
      0,
    )
    return { totalSumAssured, totalBonuses, totalProjected: totalSumAssured + totalBonuses }
  }, [insurancePolicies])

  const handleDelete = async (id) => {
    setDeleting(id)
    await deleteTransaction(id)
    setDeleting(null)
  }

  const groupedActivity = useMemo(() => {
    const grouped = {}
    for (const t of activityTransactions) {
      const key = String(t.date)
      if (!grouped[key]) grouped[key] = []
      grouped[key].push(t)
    }
    return Object.entries(grouped).sort(([a], [b]) => b.localeCompare(a))
  }, [activityTransactions])

  const monthLabel = useMemo(() => {
    const [y, m] = month.split('-').map(Number)
    return new Date(y, m - 1, 1).toLocaleDateString('en-UG', { month: 'long' })
  }, [month])

  // A holding groups assets by provider; use the full name last used for it.
  const assetFor = (name) => transactions.find((t) => identifyInvestmentProvider(t.asset) === name)?.asset ?? name

  const openHolding = (name) => {
    setSelected(name)
    setSection('activity')
    const latest = portfolio.holdings.find((h) => h.name === name)?.lastActivity
    if (latest) setMonth(String(latest).slice(0, 7))
  }

  const { total, holdings } = portfolio
  const hasAny = transactions.length > 0

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1 className="page-title">Investments</h1>
          <p className="page-subtitle">What you own, and how it is growing.</p>
        </div>
        <div className="page-header-actions">
          <Btn onClick={() => setSheet({ to: names.length ? `asset:${names[0]}` : 'new' })}>Set aside</Btn>
          <Btn variant="ghost" onClick={() => setShowUpload(true)} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Upload size={15} /> Import statement
          </Btn>
          <Btn variant="ghost" onClick={() => setAddFor('')} style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
            <Plus size={15} /> Earnings or fees
          </Btn>
        </div>
      </header>

      {sheet && <SetAsideSheet to={sheet.to} out={sheet.out} onClose={() => setSheet(null)} />}
      {hasEmergency && (
        <p className="aside-sub" style={{ marginBottom: '1rem' }}>
          Your emergency fund is on <Link to="/goals" className="inline-link">Goals</Link>, so it isn&rsquo;t counted here.
        </p>
      )}

      {showUpload && <UploadModal onClose={() => setShowUpload(false)} onImport={addTransactionsBulk} />}
      {addFor != null && (
        <AddTransactionModal
          onClose={() => setAddFor(null)}
          onAdd={addTransactionsBulk}
          names={names}
          initialName={addFor}
        />
      )}
      {showInsuranceAnalyzer && (
        <InsuranceAnalyzerModal onClose={() => setShowInsuranceAnalyzer(false)} onSaved={() => void refetchInsurance()} />
      )}

      <div className="insights-tabs inv-tabs" role="tablist" aria-label="Investments sections">
        {SECTIONS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={section === id}
            className={section === id ? 'active' : ''}
            onClick={() => setSection(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {section === 'insurance' ? (
        <>
          <Card style={{ marginBottom: '1rem' }}>
            <p style={{ fontSize: 13, color: 'var(--muted)', margin: '0 0 1rem', lineHeight: 1.5 }}>
              Life and endowment policies pay out later, so they are kept apart from your investments. Upload a policy
              statement or bonus certificate and we pull out the sum assured and bonuses.
            </p>
            <Btn onClick={() => setShowInsuranceAnalyzer(true)} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Sparkles size={15} /> Read policy documents
            </Btn>
          </Card>

          {insuranceLoading ? (
            <Spinner />
          ) : insurancePolicies.length === 0 ? (
            <EmptyState icon="🛡️" message="No policies yet. Upload a policy or bonus certificate to get started." />
          ) : (
            <>
              <div className="metric-grid" style={{ marginBottom: '1.5rem' }}>
                <MetricCard label="Expected payout" value={insuranceSummary.totalProjected} color="var(--accent)" sub="Sum assured plus bonuses" />
                <MetricCard label="Sum assured" value={insuranceSummary.totalSumAssured} />
                <MetricCard label="Bonuses so far" value={insuranceSummary.totalBonuses} color="var(--green)" />
                <MetricCard label="Policies" value={insurancePolicies.length} prefix="" />
              </div>
              <Card>
                <SectionTitle>Your policies</SectionTitle>
                {insurancePolicies.map((p, i) => {
                  const bonuses = (p.insurance_bonuses || []).reduce((b, x) => b + Number(x.amount || 0), 0)
                  return (
                    <div key={p.id} className="inv-policy" style={{ borderTop: i > 0 ? '1px solid var(--border)' : 'none' }}>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 14 }}>{p.insurer || 'Policy'}</div>
                        {p.policy_number && <div style={{ fontSize: 12, color: 'var(--muted)' }}>No. {p.policy_number}</div>}
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ fontWeight: 700 }}>UGX {fmt(Number(p.sum_assured || 0) + bonuses)}</div>
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                          {bonuses > 0 ? `incl. UGX ${fmt(bonuses)} bonuses` : 'sum assured'}
                        </div>
                        <Btn size="sm" variant="ghost" style={{ marginTop: 6 }} onClick={() => setSheet({ to: `asset:${policyName(p)}` })}>
                          Set aside premium
                        </Btn>
                      </div>
                    </div>
                  )
                })}
              </Card>
            </>
          )}
        </>
      ) : loading ? (
        <Spinner />
      ) : !hasAny ? (
        <>
          <MisfiledExpenses investmentTxs={transactions} />
          <GettingStarted onAdd={() => setSheet({ to: 'new' })} onImport={() => setShowUpload(true)} />
        </>
      ) : section === 'portfolio' ? (
        <>
          <MisfiledExpenses investmentTxs={transactions} />
          <Card className="inv-hero">
            <div className="inv-hero-label">Worth now</div>
            <div className="inv-hero-amount">UGX {fmt(total.value)}</div>
            <Growth amount={total.growth} pct={total.growthPct} size={14} />
            <div className="inv-hero-stats">
              <div>
                <span>You put in</span>
                <strong>UGX {fmt(total.netPutIn)}</strong>
                <small>after withdrawals</small>
              </div>
              <div>
                <span>Earned</span>
                <strong style={{ color: 'var(--green)' }}>UGX {fmt(total.earned)}</strong>
                <small>interest &amp; dividends</small>
              </div>
              <div>
                <span>Fees &amp; tax</span>
                <strong style={{ color: total.fees ? 'var(--amber)' : undefined }}>UGX {fmt(total.fees)}</strong>
                <small>all time</small>
              </div>
            </div>
            {!total.allFromStatements && (
              <p className="inv-hero-note">
                Some values are estimated from what you added. Import a statement to use the real balance.
              </p>
            )}
          </Card>

          <SectionTitle style={{ margin: '1.5rem 0 0.75rem' }}>Your investments</SectionTitle>
          <div className="inv-holdings">
            {holdings.map((h) => (
              <Card key={h.name} className="inv-holding">
                <button type="button" className="inv-holding-main" onClick={() => openHolding(h.name)}>
                  <div className="inv-holding-top">
                    <span className="inv-holding-name">{h.name}</span>
                    <ChevronRight size={15} aria-hidden style={{ color: 'var(--muted)' }} />
                  </div>
                  <div className="inv-holding-value">UGX {fmt(h.value)}</div>
                  <Growth amount={h.growth} pct={h.growthPct} size={12} />
                  <div className="inv-holding-meta">
                    Put in UGX {fmt(h.netPutIn)}
                    {h.earned > 0 && ` · earned UGX ${fmt(h.earned)}`}
                  </div>
                  <div className="inv-holding-asof">
                    {h.fromStatement ? (
                      <>
                        <FileText size={11} aria-hidden /> Statement balance, {shortDate(h.asOf)}
                      </>
                    ) : (
                      <>Estimated · last activity {shortDate(h.lastActivity)}</>
                    )}
                  </div>
                </button>
                <div className="inv-holding-actions">
                  <button type="button" className="inv-holding-add" onClick={() => setSheet({ to: `asset:${assetFor(h.name)}` })}>
                    Set aside
                  </button>
                  <button type="button" className="inv-holding-add" onClick={() => setSheet({ to: `asset:${assetFor(h.name)}`, out: true })}>
                    Take out
                  </button>
                  <button type="button" className="inv-holding-add" onClick={() => setAddFor(assetFor(h.name))}>
                    Earnings
                  </button>
                </div>
              </Card>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="inv-activity-bar">
            <MonthPicker value={month} onChange={setMonth} />
            {(monthHoldings.length > 1 || selected !== 'all') && (
              <select
                value={selected}
                onChange={(e) => setSelected(e.target.value)}
                aria-label="Investment"
                className="inv-activity-filter"
              >
                <option value="all">All investments</option>
                {[...new Set([...monthHoldings, ...(selected !== 'all' ? [selected] : [])])].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            )}
          </div>

          {activityTransactions.length > 0 && (
            <p className="inv-month-summary">
              In {monthLabel} you put in <strong>UGX {fmt(flows.putIn)}</strong>
              {flows.earned > 0 && (
                <>
                  , earned <strong style={{ color: 'var(--green)' }}>UGX {fmt(flows.earned)}</strong>
                </>
              )}
              {flows.takenOut > 0 && (
                <>
                  , took out <strong>UGX {fmt(flows.takenOut)}</strong>
                </>
              )}
              {flows.fees > 0 && (
                <>
                  {' '}and paid <strong style={{ color: 'var(--amber)' }}>UGX {fmt(flows.fees)}</strong> in fees
                </>
              )}
              .
            </p>
          )}

          {activityTransactions.length === 0 ? (
            <EmptyState
              icon="📋"
              message={`Nothing ${selected === 'all' ? '' : `for ${selected} `}in ${monthLabel}.`}
              action={
                <Btn size="sm" onClick={() => setSheet({ to: selected === 'all' ? 'new' : `asset:${assetFor(selected)}` })}>
                  Set money aside
                </Btn>
              }
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              {groupedActivity.map(([date, items]) => (
                <div key={date}>
                  <div className="inv-day">{formatActivityDate(date)}</div>
                  <Card style={{ padding: 0, overflow: 'hidden' }}>
                    {items.map((tx, i) => (
                      <div key={tx.id} style={{ borderTop: i > 0 ? '1px solid var(--border)' : 'none' }}>
                        <ActivityRow tx={tx} deleting={deleting} onDelete={handleDelete} />
                      </div>
                    ))}
                  </Card>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}
