import { useEffect, useMemo, useState } from 'react'
import { FileUp, Landmark, LockKeyhole, X } from 'lucide-react'
import { fmt } from '../lib/constants'
import { incomeSourceOptions } from '../lib/income'
import { useAppSettings } from '../context/useAppSettings'
import { useAuth } from '../context/useAuth'
import { useSpace } from '../context/useSpace'
import { useToast } from '../context/toastContext'
import { mergeStatements } from '../lib/bankStatement'
import { readStatementFile } from '../lib/bankStatementFile'
import { compareStatement } from '../lib/statementMatch'
import { loadRecordedEntries } from '../lib/statementRecords'
import CategorySelect from './CategorySelect'
import { useCategoryMemory } from '../lib/categorySuggest'
import { buildDraft, draftAmount, saveDrafts } from '../lib/smsImport'
import { Btn, Card, Spinner } from './UI'

const NO_ACCOUNTS = []
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const dayText = (date) => new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
const monthText = (month) => new Date(`${month}-01T12:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
const sum = (rows) => rows.reduce((s, r) => s + r.amount, 0)

function Amount({ row }) {
  return (
    <span className="statement-amount" style={row.direction === 'in' ? { color: 'var(--green)' } : undefined}>
      {row.direction === 'in' ? '+' : '−'}UGX {fmt(row.amount)}
    </span>
  )
}

/** One statement line that isn't in Earmark, ready to add. */
function MissedRow({ row, draft, onChange, categories, incomeSources, spaceId }) {
  const adding = draft.include && draft.kind !== 'skip'
  return (
    <li className={`statement-row${adding ? '' : ' statement-row--off'}`}>
      <div className="statement-row-top">
        <input
          type="checkbox"
          checked={adding}
          onChange={(e) =>
            onChange({
              include: e.target.checked,
              // Cash and own transfers start as "not spending"; ticking one makes it count.
              ...(e.target.checked && draft.kind === 'skip' ? { kind: row.direction === 'in' ? 'income' : 'expense' } : {}),
            })
          }
          aria-label={`Add ${draft.description}`}
        />
        <span className="statement-date">{dayText(row.date)}</span>
        <input
          className="statement-desc"
          value={draft.description}
          onChange={(e) => onChange({ description: e.target.value })}
          aria-label="Description"
        />
        <Amount row={row} />
      </div>
      <div className="statement-row-fields">
        <select
          value={draft.kind}
          onChange={(e) => onChange({ kind: e.target.value, include: e.target.value !== 'skip' })}
          aria-label="Type"
        >
          {row.direction === 'in' ? <option value="income">Income</option> : <option value="expense">Expense</option>}
          <option value="investment">Investment</option>
          <option value="skip">{row.tx.kind === 'transfer' ? row.tx.label : "Don't add"}</option>
        </select>
        {draft.kind === 'expense' && (
          <CategorySelect value={draft.category} categories={categories} spaceId={spaceId} onChange={(category) => onChange({ category })} aria-label="Category" />
        )}
        {draft.kind === 'income' && (
          <select value={draft.source} onChange={(e) => onChange({ source: e.target.value })} aria-label="Income source">
            {incomeSources.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        )}
        {draft.kind === 'investment' && (
          <input
            value={draft.investment.asset}
            onChange={(e) => onChange({ investment: { ...draft.investment, asset: e.target.value } })}
            aria-label="Which investment"
            placeholder="Which investment"
          />
        )}
        {row.count > 1 && <span className="statement-note">{row.count} charges added up</span>}
      </div>
    </li>
  )
}

function PairRow({ row, onReject }) {
  return (
    <li className="statement-pair">
      <span className="statement-date">{dayText(row.date)}</span>
      <span className="statement-pair-text">
        <span>{row.description}</span>
        <span className="statement-note">
          In Earmark: {row.entry.label}, {dayText(row.entry.date)}
          {Math.abs(row.entry.amount - row.amount) >= 1 && `, UGX ${fmt(row.entry.amount)}`}
        </span>
      </span>
      <Amount row={row} />
      {onReject && (
        <button type="button" className="statement-link" onClick={onReject}>Not the same</button>
      )}
    </li>
  )
}

function PasswordForm({ locked, busy, onSubmit }) {
  const [password, setPassword] = useState('')
  return (
    <form
      className="statement-password"
      onSubmit={(e) => {
        e.preventDefault()
        if (password) onSubmit(password)
      }}
    >
      <label htmlFor="statement-password">
        <LockKeyhole size={14} aria-hidden /> {locked.file.name}: {locked.message}
      </label>
      <div>
        <input id="statement-password" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} />
        <Btn size="sm" type="submit" disabled={busy || !password}>Open</Btn>
      </div>
      <span className="statement-note">Used once on this device to open the file, and not saved.</span>
    </form>
  )
}

/** Upload bank statements and see what was recorded and what was missed. */
export default function StatementCheckModal({ onClose }) {
  const { settings } = useAppSettings()
  const { user } = useAuth()
  const { activeSpace, activeSpaceId } = useSpace()
  const toast = useToast()
  const memory = useCategoryMemory()
  const ownAccounts = settings.sms_automation?.own_accounts ?? NO_ACCOUNTS
  const categories = useMemo(() => settings.budget.map((b) => b.category), [settings.budget])
  const incomeSources = useMemo(() => incomeSourceOptions(settings), [settings])

  const [files, setFiles] = useState([])
  const [locked, setLocked] = useState([])
  const [errors, setErrors] = useState([])
  const [reading, setReading] = useState(false)
  const [entries, setEntries] = useState(null)
  const [edits, setEdits] = useState({})
  const [rejected, setRejected] = useState(() => new Set())
  const [saving, setSaving] = useState(false)

  const rows = useMemo(() => mergeStatements(files.map((f) => f.statement)), [files])
  const start = rows[0]?.date
  const end = rows.at(-1)?.date

  const userId = user?.id

  useEffect(() => {
    if (!start || !userId) return undefined
    let live = true
    loadRecordedEntries(userId, start, end, { spaceId: activeSpaceId })
      .then((list) => live && setEntries(list))
      .catch((e) => live && setErrors([`Couldn't load what you've recorded: ${e.message}`]))
    return () => {
      live = false
    }
    // `rows`: adding a file with the same dates still has to load again.
  }, [rows, start, end, userId, activeSpaceId])

  const readFiles = async (list, password) => {
    setReading(true)
    setErrors([])
    const read = []
    const failed = []
    const needPassword = []
    for (const file of list) {
      try {
        read.push({ name: file.name, statement: await readStatementFile(file, { password }) })
      } catch (e) {
        if (e.name === 'StatementPasswordError') needPassword.push({ file, message: e.message })
        else failed.push(`${file.name}: ${e.message}`)
      }
    }
    if (read.length) {
      // Line ids depend on which files are open, so earlier choices no longer apply.
      setEntries(null)
      setEdits({})
      setRejected(new Set())
      setFiles((prev) => [...prev.filter((f) => !read.some((r) => r.name === f.name)), ...read])
    }
    setLocked((prev) => [...prev.filter((l) => !list.includes(l.file)), ...needPassword])
    setErrors(failed)
    setReading(false)
  }

  const report = useMemo(
    () => (entries && rows.length ? compareStatement(rows, entries, { ownAccounts, rejected }) : null),
    [rows, entries, ownAccounts, rejected],
  )

  const drafts = useMemo(() => {
    if (!report) return new Map()
    const paymentMethods = settings.payment_methods?.length ? settings.payment_methods : ['Bank transfer']
    const card = paymentMethods.find((m) => /card/i.test(m))
    const opts = { categories, paymentMethods, incomeSources, memory, investmentsCategory: settings.investments_category }
    return new Map(
      [...report.missing, ...report.aside].map((r) => {
        const draft = buildDraft(r.tx, r.id, opts)
        if (r.tx.label === 'Card payment' && card) draft.payment_method = card
        return [r.id, { ...draft, ...edits[r.id] }]
      }),
    )
  }, [report, edits, categories, incomeSources, memory, settings.payment_methods, settings.investments_category])

  const chosen = [...drafts.values()].filter((d) => d.include && d.kind !== 'skip' && draftAmount(d, false) > 0)
  const change = (id, patch) => setEdits((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }))

  const save = async () => {
    setSaving(true)
    setErrors([])
    const res = await saveDrafts(chosen, { includeFees: false, fallbackCategory: categories[0], sharedProfileId: activeSpaceId })
    const saved = res.expenses + res.income + res.investments
    if (res.error) setErrors([`Some lines didn't save. ${res.error.message}`])
    if (saved) {
      toast(`Added ${plural(saved, 'missed entry', 'missed entries')} from your statement`)
      // Compare again, so what was just added shows as recorded.
      try {
        setEntries(await loadRecordedEntries(userId, start, end, { spaceId: activeSpaceId }))
      } catch (e) {
        setErrors([`Saved, but couldn't compare again: ${e.message}`])
      }
    }
    setSaving(false)
  }

  const renderMissed = (list) => (
    <ul className="statement-list">
      {list.map((r) => (
        <MissedRow
          key={r.id}
          row={r}
          draft={drafts.get(r.id)}
          onChange={(patch) => change(r.id, patch)}
          categories={categories}
          spaceId={activeSpaceId}
          incomeSources={incomeSources}
        />
      ))}
    </ul>
  )

  const gaps = files.reduce((s, f) => s + f.statement.gaps, 0)
  const missedOut = report?.missing.filter((r) => r.direction === 'out') ?? []
  const missedIn = report?.missing.filter((r) => r.direction === 'in') ?? []
  const recorded = report ? report.matched.length + report.check.length : 0

  return (
    <div className="modal-backdrop" role="presentation">
      <Card className="modal-card statement-check">
        <div className="statement-head">
          <h2><Landmark size={18} aria-hidden /> Check a bank statement</h2>
          <button type="button" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <p className="statement-intro">
          Add one or more statements to see what you recorded and what you missed. PDF, Excel and CSV files work. They are
          read on this device and never uploaded.
        </p>

        <label className={`statement-drop${reading ? ' statement-drop--busy' : ''}`}>
          <FileUp size={18} aria-hidden />
          {reading ? 'Reading…' : files.length ? 'Add another statement' : 'Choose statements'}
          <input
            type="file"
            multiple
            disabled={reading}
            accept=".pdf,.csv,.txt,.tsv,.xlsx,application/pdf,text/csv"
            onChange={(e) => {
              const list = [...e.target.files]
              e.target.value = ''
              if (list.length) void readFiles(list)
            }}
          />
        </label>

        {files.length > 0 && (
          <ul className="statement-files">
            {files.map((f) => (
              <li key={f.name}>
                <span>{f.name}</span>
                <span className="statement-note">
                  {plural(f.statement.rows.length, 'line')}, {dayText(f.statement.start)} to {dayText(f.statement.end)}
                </span>
                <button
                  type="button"
                  aria-label={`Remove ${f.name}`}
                  onClick={() => {
                    setEdits({})
                    setRejected(new Set())
                    setFiles((prev) => prev.filter((x) => x !== f))
                  }}
                >
                  <X size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}

        {locked.map((l) => (
          <PasswordForm key={`${l.file.name}-${l.file.size}`} locked={l} busy={reading} onSubmit={(pw) => void readFiles([l.file], pw)} />
        ))}
        {errors.map((e) => <p key={e} className="statement-error" role="alert">{e}</p>)}

        {rows.length > 0 && !report && !errors.length && <Spinner />}

        {report && (
          <>
            <div className="statement-summary">
              <strong>
                {report.missing.length
                  ? `${plural(report.missing.length, 'thing')} on your statement ${report.missing.length === 1 ? "isn't" : "aren't"} in Earmark`
                  : 'Everything on your statement is recorded'}
              </strong>
              <span className="statement-note">{plural(recorded, 'line')} matched what you recorded.</span>
              {report.months.length > 0 && (
                <table>
                  <thead>
                    <tr><th scope="col">Money out</th><th scope="col">Recorded</th><th scope="col">Missed</th></tr>
                  </thead>
                  <tbody>
                    {report.months.map((m) => (
                      <tr key={m.month}>
                        <th scope="row">{monthText(m.month)}</th>
                        <td>{fmt(m.recorded)}</td>
                        <td className={m.missed ? 'statement-missed' : undefined}>{fmt(m.missed)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            {gaps > 0 && (
              <p className="statement-warning">
                The running balance doesn&apos;t add up in {plural(gaps, 'place')}, so some lines may be missing or misread.
                Check the amounts against your statement.
              </p>
            )}

            {missedOut.length > 0 && (
              <section>
                <h3>Money out you missed <span>UGX {fmt(sum(missedOut))}</span></h3>
                {renderMissed(missedOut)}
              </section>
            )}
            {missedIn.length > 0 && (
              <section>
                <h3>Money in you missed <span>UGX {fmt(sum(missedIn))}</span></h3>
                {renderMissed(missedIn)}
              </section>
            )}
            {report.check.length > 0 && (
              <section>
                <h3>Probably recorded, worth a look</h3>
                <ul className="statement-list">
                  {report.check.map((r) => (
                    <PairRow key={r.id} row={r} onReject={() => setRejected((prev) => new Set(prev).add(`${r.id}|${r.entry.id}`))} />
                  ))}
                </ul>
              </section>
            )}
            {report.aside.length > 0 && (
              <details>
                <summary>Not counted as spending ({report.aside.length})</summary>
                <p className="statement-note">
                  Cash you withdrew, money between your own accounts and reversed payments. Tick one if it should count.
                </p>
                {renderMissed(report.aside)}
              </details>
            )}
            {report.extra.length > 0 && (
              <details>
                <summary>In Earmark but not on the statement ({report.extra.length})</summary>
                <p className="statement-note">
                  Card and bank expenses from these dates. They may be from another account, entered twice, or have a
                  different amount.
                </p>
                <ul className="statement-list">
                  {report.extra.map((e) => (
                    <li key={e.id} className="statement-pair">
                      <span className="statement-date">{dayText(e.date)}</span>
                      <span className="statement-pair-text">{e.label}</span>
                      <Amount row={e} />
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {report.matched.length > 0 && (
              <details>
                <summary>Recorded ({report.matched.length})</summary>
                <ul className="statement-list">
                  {report.matched.map((r) => <PairRow key={r.id} row={r} />)}
                </ul>
              </details>
            )}
          </>
        )}

        <div className="statement-actions">
          {chosen.length > 0 && (
            <Btn onClick={() => void save()} disabled={saving}>
              {saving ? 'Adding…' : `Add ${plural(chosen.length, 'entry', 'entries')}`}
            </Btn>
          )}
          <Btn variant="ghost" onClick={onClose} disabled={saving}>{report ? 'Done' : 'Cancel'}</Btn>
          {chosen.length > 0 && activeSpace && <span className="statement-note">Saved to {activeSpace.name}</span>}
        </div>
      </Card>
    </div>
  )
}
