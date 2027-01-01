import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { Pencil, ShoppingBasket, Trash2, X } from 'lucide-react'
import { fmt } from '../lib/constants'
import {
  LASTS_UNITS, UNITS, describePlan, formatQty, lastsDays, monthlyCost, normalizeItem, plural, trackBudgetItems, withCount,
  withIgnored,
} from '../lib/budgetItems'
import { coverText, pastDate, refillLink, stateLabel, untilDate } from '../lib/budgetItemText'
import ItemBar from './ItemBar'

const grouped = (text) => {
  const n = Number(String(text).replace(/[^\d]/g, '')) || 0
  return n ? new Intl.NumberFormat('en-US').format(n) : ''
}
/** Nobody prices one gram: those keep one price for the whole amount. */
const pricedWhole = (unit) => unit === 'g' || unit === 'ml'
/** The price box for a total: per tray or kg, or the total itself for grams. */
const priceText = (total, qty, unit) => grouped(Math.round(pricedWhole(unit) ? total : total / (Number(qty) || 1)))

const decimal = (text) => String(text).replace(',', '.').replace(/[^\d.]/g, '')

const boughtOn = (row, date) => row?.refills.find((r) => r.date === date)?.qty ?? 0

/** Add an item, or change its plan. */
function ItemForm({ row, lines, budget, expenses, planning, today, busy, error, onSave, onDelete, onCancel }) {
  const item = row?.item
  const [name, setName] = useState(item?.name ?? '')
  const [category, setCategory] = useState(
    row?.category ?? (lines.find((l) => l.items?.length) || lines.find((l) => l.type === 'variable') || lines[0])?.category ?? '',
  )
  const [qty, setQty] = useState(item ? String(item.qty) : '')
  const [unit, setUnit] = useState(item?.unit ?? 'kg')
  const [lasts, setLasts] = useState(String(item?.lasts ?? 1))
  const [lastsUnit, setLastsUnit] = useState(item?.lasts_unit ?? 'month')
  const [price, setPrice] = useState(item?.price ? priceText(item.price, item.qty, item.unit) : '')
  const [priceTouched, setPriceTouched] = useState(false)
  const [aka, setAka] = useState(item?.aka ?? '')
  const [have, setHave] = useState('')

  const one = UNITS.find((u) => u.id === unit).one
  const typedPrice = Number(price.replace(/\D/g, '')) || 0
  // An untouched plan keeps its exact price, so opening and saving never rounds it.
  const total = item && !priceTouched && Number(qty) === item.qty && unit === item.unit
    ? item.price
    : Math.round(pricedWhole(unit) ? typedPrice : typedPrice * Number(qty))
  const changeUnit = (next) => {
    if (total && pricedWhole(next) !== pricedWhole(unit)) setPrice(priceText(total, qty, next))
    setUnit(next)
  }

  const draft = useMemo(
    () => ({ ...item, name, aka, qty: Number(qty), unit, lasts: Number(lasts), lasts_unit: lastsUnit, price: total }),
    [item, name, aka, qty, unit, lasts, lastsUnit, total],
  )
  const ready = name.trim().length > 1 && Number(qty) > 0 && Number(lasts) > 0
  // What your expenses already say about it, before you save.
  const found = useMemo(() => {
    if (!ready) return null
    let clean = normalizeItem({ ...draft, id: draft.id || 'draft' })
    const track = (it) => {
      const items = [...(line?.items || []).filter((i) => i.id !== it.id), it]
      return trackBudgetItems([{ ...line, items }], expenses, today).find((r) => r.item.id === it.id)
    }
    const line = budget.find((b) => b.category === category)
    const row = track(clean)
    if (have === '') return row
    clean = withCount(clean, { date: today, left: Number(have), bought: boughtOn(row, today) })
    return track(clean)
  }, [ready, draft, budget, category, expenses, today, have])
  const cover = found && coverText(found, planning, today)

  const submit = (e) => {
    e.preventDefault()
    const clean = have !== '' && normalizeItem(draft)
    onSave(category, clean ? withCount(clean, { date: today, left: Number(have), bought: boughtOn(found, today) }) : draft, !item)
  }

  return (
    <form className="item-form" onSubmit={submit}>
      <label className="budget-field">
        <span>What do you buy?</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sugar" maxLength={60} />
      </label>

      <label className="budget-field">
        <span>Budget line</span>
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          {lines.map((l) => (
            <option key={l.category} value={l.category}>{l.category}</option>
          ))}
        </select>
      </label>

      <div className="item-form-pair">
        <label className="budget-field">
          <span>How much each time?</span>
          <input inputMode="decimal" value={qty} onChange={(e) => setQty(decimal(e.target.value))} placeholder="e.g. 3" />
        </label>
        <label className="budget-field">
          <span>Measured in</span>
          <select value={unit} onChange={(e) => changeUnit(e.target.value)}>
            {UNITS.map((u) => (
              <option key={u.id} value={u.id}>{u.many}</option>
            ))}
          </select>
        </label>
      </div>

      <div className="item-form-pair">
        <label className="budget-field">
          <span>Should last</span>
          <input inputMode="numeric" value={lasts} onChange={(e) => setLasts(e.target.value.replace(/\D/g, ''))} />
        </label>
        <label className="budget-field">
          <span>Days, weeks or months</span>
          <select value={lastsUnit} onChange={(e) => setLastsUnit(e.target.value)}>
            {LASTS_UNITS.map((u) => (
              <option key={u.id} value={u.id}>{lasts === '1' ? u.one : u.many}</option>
            ))}
          </select>
        </label>
      </div>

      <label className="budget-field">
        <span>{pricedWhole(unit) ? 'Usual price for that much' : `Usual price for 1 ${one}`} (optional)</span>
        <div className="budget-amount-input">
          <em>UGX</em>
          <input inputMode="numeric" value={price} onChange={(e) => {
            setPrice(grouped(e.target.value))
            setPriceTouched(true)
          }} placeholder="0" />
        </div>
        {total > 0 && Number(qty) !== 1 && !pricedWhole(unit) && (
          <small className="item-hint">{formatQty(Number(qty), unit)} for UGX {fmt(total)}</small>
        )}
      </label>

      {!item && (
        <label className="budget-field">
          <span>How much do you have now? In {UNITS.find((u) => u.id === unit).many} (optional)</span>
          <input inputMode="decimal" value={have} onChange={(e) => setHave(decimal(e.target.value))} placeholder="Leave empty if you’re not sure" />
        </label>
      )}

      <label className="budget-field">
        <span>Other names you use for it (optional)</span>
        <input value={aka} onChange={(e) => setAka(e.target.value)} placeholder="e.g. Kakira, sukaali" maxLength={120} />
      </label>

      {cover && (
        <div className="item-ask" aria-live="polite">
          <p><strong>{cover.bought}</strong> {cover.lasts} {cover.plan}</p>
        </div>
      )}
      {ready && (
        <p className="budget-sheet-sum">
          {found?.last
            ? `Found ${plural(found.refills.length, 'refill')} in your ${category} expenses, the last on ${pastDate(found.last.date, today)}. `
            : `Expenses in ${category} that mention “${name.trim()}” will refill it. `}
          {draft.price > 0 && `About UGX ${fmt(monthlyCost(normalizeItem(draft)))} a month.`}
        </p>
      )}
      {error && <p className="budget-sheet-error">{error}</p>}

      <div className="budget-sheet-actions">
        {item && (
          <button type="button" className="budget-sheet-delete" onClick={onDelete} disabled={busy}>
            <Trash2 size={16} /> Delete
          </button>
        )}
        <button type="button" className="budget-btn budget-btn--ghost" onClick={onCancel}>Cancel</button>
        <button type="submit" className="budget-btn" disabled={busy}>{busy ? 'Saving…' : item ? 'Save' : 'Add item'}</button>
      </div>
    </form>
  )
}

function refillNote(r, unit) {
  const over = r.leftover > 0 ? `${r.leftoverKnown ? '' : 'about '}${formatQty(r.leftover, unit)} left over` : r.leftoverKnown ? 'had run out' : ''
  if (r.timing === 'early') return [`${plural(r.early, 'day')} early`, over].filter(Boolean).join(', ')
  if (r.timing === 'late') return `${plural(-r.early, 'day')} after planned`
  if (r.timing === 'on-time') return 'on time'
  return 'first refill'
}

/** Where one item stands: what's left, how refills went against the plan, and quick corrections. */
function ItemDetail({ row, planning, today, busy, error, onChange, onEdit }) {
  const navigate = useNavigate()
  const { item, category, state, left, full, runsOut, last, pace, refills } = row
  const [counting, setCounting] = useState(false)
  const [amount, setAmount] = useState('')
  const unit = UNITS.find((u) => u.id === item.unit)
  const cover = planning.start > today ? coverText(row, planning, today) : null

  const count = (date, value, bought) => onChange(category, withCount(item, { date, left: value, bought }))
  const countNow = (value) => {
    setCounting(false)
    count(today, value, boughtOn(row, today))
  }
  // An early refill leaves a question only you can answer: was there any left?
  const ask = last?.timing === 'early' && last.leftover > 0 && !item.counts.some((c) => c.date >= last.date)

  return (
    <div className="item-form">
      <div className="item-hero">
        <span className="item-hero-top">
          <b>{state === 'new' ? describePlan(item) : state === 'out' ? 'None left' : `About ${formatQty(left, item.unit)} left`}</b>
          <span className={`item-state is-${state}`}>{stateLabel(row)}</span>
        </span>
        <ItemBar row={row} large />
        <small>
          {state === 'new'
            ? `Log an expense in ${category} that mentions “${item.name}” and it starts counting down.`
            : `Of ${formatQty(full, item.unit)} · plan is ${describePlan(item)}${state === 'out' ? '' : ` · refill ${untilDate(runsOut, today)}`}`}
        </small>
      </div>

      {cover && (
        <div className="item-ask">
          <p><strong>{cover.bought}</strong> {cover.lasts} {cover.plan}</p>
        </div>
      )}

      {ask && (
        <div className="item-ask">
          <p>
            You refilled on {pastDate(last.date, today)}, {plural(last.early, 'day')} before planned. Was there any left?
          </p>
          <div>
            <button type="button" disabled={busy} onClick={() => count(last.date, last.leftover, 0)}>
              Yes, about {formatQty(last.leftover, item.unit)}
            </button>
            <button type="button" disabled={busy} onClick={() => count(last.date, 0, 0)}>No, it had run out</button>
          </div>
        </div>
      )}

      {pace && (
        <div className="item-ask">
          <p>
            Lately {formatQty(item.qty, item.unit)} lasts you about {plural(pace.days, 'day')}, not {lastsDays(item)}.
            {pace.faster && item.price > 0 && ` At that pace it’s about UGX ${fmt((item.price / pace.days) * (365 / 12))} a month.`}
          </p>
          <div>
            <button type="button" disabled={busy} onClick={() => onChange(category, { ...item, lasts: pace.days, lasts_unit: 'day' })}>
              Plan for {plural(pace.days, 'day')}
            </button>
          </div>
        </div>
      )}

      <div className="item-actions">
        <button type="button" className="budget-btn" onClick={() => navigate(refillLink(item, category))}>
          <ShoppingBasket size={15} /> Log a refill
        </button>
        {state !== 'new' && state !== 'out' && (
          <button type="button" className="budget-btn budget-btn--ghost" disabled={busy} onClick={() => countNow(0)}>It’s finished</button>
        )}
        <button type="button" className="budget-btn budget-btn--ghost" aria-expanded={counting} onClick={() => setCounting((v) => !v)}>
          Set what’s left
        </button>
      </div>
      {counting && (
        <form
          className="item-count"
          onSubmit={(e) => {
            e.preventDefault()
            if (amount !== '') countNow(Number(amount))
          }}
        >
          <input
            inputMode="decimal"
            autoFocus
            value={amount}
            onChange={(e) => setAmount(decimal(e.target.value))}
            aria-label={`How much is left, in ${unit.many}`}
            placeholder="0"
          />
          <span>{unit.many}</span>
          <button type="submit" className="budget-btn budget-btn--sm" disabled={busy || amount === ''}>Save</button>
        </form>
      )}
      {error && <p className="budget-sheet-error">{error}</p>}

      {refills.length > 0 && (
        <div className="item-history">
          <h3>Refills</h3>
          <ul>
            {refills.slice(-8).reverse().map((r) => (
              <li key={r.date}>
                <div className="item-history-top">
                  <strong>{pastDate(r.date, today)}</strong>
                  <span className={r.timing === 'early' ? 'is-warn' : ''}>{refillNote(r, item.unit)}</span>
                </div>
                {r.purchases.map((p) => (
                  <div key={p.id} className="item-history-buy">
                    <span>
                      {p.description} · {p.estimated ? 'about ' : ''}{formatQty(p.qty, item.unit)} · UGX {fmt(p.amount)}
                      {!p.estimated && p.qty !== 1 && !pricedWhole(item.unit) && ` (${fmt(p.amount / p.qty)} per ${unit.one})`}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onChange(category, withIgnored(item, p.id))}
                      aria-label={`${p.description} isn’t ${item.name}`}
                    >
                      Not this
                    </button>
                  </div>
                ))}
              </li>
            ))}
          </ul>
          {refills.some((r) => r.estimated) && (
            <p className="item-hint">“About” means the expense doesn’t say how much you bought. Fill in its quantity to be exact.</p>
          )}
        </div>
      )}

      <div className="budget-sheet-actions">
        <button type="button" className="budget-btn budget-btn--ghost" onClick={onEdit}>
          <Pencil size={15} /> Change plan
        </button>
      </div>
    </div>
  )
}

export default function BudgetItemSheet({ row, lines, budget, expenses, planning, today, busy, error, onSave, onDelete, onClose }) {
  const [editing, setEditing] = useState(!row)
  const sheetRef = useRef(null)
  const isNew = !row

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  useEffect(() => {
    if (isNew) sheetRef.current?.querySelector('input')?.focus({ preventScroll: true })
    else sheetRef.current?.focus({ preventScroll: true })
  }, [isNew])

  return createPortal(
    <div className="budget-sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={sheetRef} tabIndex={-1} className="budget-sheet" role="dialog" aria-modal="true" aria-labelledby="item-sheet-title">
        <div className="budget-sheet-head">
          <h2 id="item-sheet-title">{isNew ? 'New item' : row.item.name}</h2>
          <button type="button" className="budget-sheet-close" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        {editing ? (
          <ItemForm
            row={row}
            lines={lines}
            budget={budget}
            expenses={expenses}
            planning={planning}
            today={today}
            busy={busy}
            error={error}
            onSave={async (category, draft) => {
              if ((await onSave(category, draft)) && !isNew) setEditing(false)
            }}
            onDelete={onDelete}
            onCancel={() => (isNew ? onClose() : setEditing(false))}
          />
        ) : (
          <ItemDetail row={row} planning={planning} today={today} busy={busy} error={error} onChange={onSave} onEdit={() => setEditing(true)} />
        )}
      </div>
    </div>,
    document.body,
  )
}
