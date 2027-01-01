import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, PieChart, Plus } from 'lucide-react'
import { useAppSettings } from '../context/useAppSettings'
import { usePersonalSettings } from '../context/usePersonalSettings'
import { useSpace } from '../context/useSpace'
import { useToast } from '../context/toastContext'
import { useExpensesHistory, useExpensesRange, useIncomeRange, useInvestmentsRange } from '../lib/hooks'
import { fmt, getCurrentMonth } from '../lib/constants'
import { categoryEmoji } from '../lib/categoryEmoji'
import { PERIODS, describeLine, monthOverride, normalizeLine, periodInfo, periodRange, MONTH_SHORT } from '../lib/budgetPeriods'
import { buildBudgetView, lineInUse, removeLine, renameBudgetReferences, upsertLine } from '../lib/budgetEdits'
import { renameCategoryEverywhere } from '../lib/budgetRename'
import { incomeSummary, sumCarriedOver, sumLoggedIncome } from '../lib/income'
import { monthBounds, previousMonth } from '../lib/monthReview'
import { GOALS_LINE, setAsideMoves, withSetAside } from '../lib/setAside'
import { useSavingsGoals } from '../lib/useSavingsGoals'
import { hasOwnPlan, incomeForRange, usualPlan } from '../lib/incomePlan'
import IncomeChangeCard from '../components/IncomeChangeCard'
import { normalizeBudget } from '../lib/sharedBudget'
import { saveSharedBudget } from '../lib/sharedProfiles'
import { ITEM_HISTORY_MONTHS, deleteItem, monthlyCost, normalizeItems, plural, saveItem, trackBudgetItems } from '../lib/budgetItems'
import { billsByLine, lineForBills, withoutLine } from '../lib/budgetBills'
import { useBills } from '../lib/useBills'
import { FREQUENCIES } from '../lib/recurringSchedule'
import { confirmAction } from '../lib/confirm'
import { Card, Spinner } from '../components/UI'
import BudgetLineSheet from '../components/BudgetLineSheet'
import { LineBillsSummary } from '../components/LineBills'
import BudgetItems from '../components/BudgetItems'
import BudgetItemSheet from '../components/BudgetItemSheet'
import { planningRange } from '../lib/budgetItemText'
import SetAsideSheet from '../components/SetAsideSheet'

const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const VIEW_KEY = 'earmark:budget-view'

function readView() {
  try {
    const v = localStorage.getItem(VIEW_KEY)
    return PERIODS.some((p) => p.id === v) ? v : 'month'
  } catch {
    return 'month'
  }
}

const frequencyLabel = (bill) => FREQUENCIES.find((f) => f.value === bill.frequency)?.label.toLowerCase() ?? ''

/** When a due bill next lands, from a month ('YYYY-MM'). */
function nextDue(line, fromYm) {
  const l = normalizeLine(line)
  if (l.timing !== 'due') return null
  const m = Number(fromYm.slice(5, 7))
  const next = l.due_months.find((d) => d >= m) ?? l.due_months[0]
  return MONTH_SHORT[next - 1]
}

function LineRow({ row, view, rangeStartYm, items, bills, onOpen }) {
  const { line, planned, spent, left, over, pct } = row
  const l = normalizeLine(line)
  const savings = line.type === 'savings'
  const own = view === 'month' ? monthOverride(line, rangeStartYm) : null
  const showHow = own === null && (l.period !== view || l.timing === 'due')
  const due = planned === 0 ? nextDue(line, rangeStartYm) : null
  return (
    <button type="button" className={`budget-line${over ? ' is-over' : ''}`} onClick={() => onOpen(line)}>
      <span className="budget-line-emoji" aria-hidden style={{ '--line': line.color || 'var(--accent)' }}>
        {categoryEmoji(line.category, line)}
      </span>
      <span className="budget-line-main">
        <span className="budget-line-top">
          <strong>{line.category}</strong>
          <span className="budget-line-planned">{due ? `due ${due}` : `UGX ${fmt(planned)}`}</span>
        </span>
        <span className="budget-bar" aria-hidden>
          <i style={{ width: `${pct}%`, background: over ? 'var(--red)' : line.color || 'var(--accent)' }} />
        </span>
        <span className="budget-line-bottom">
          <span>{showHow ? describeLine(line, fmt) : savings ? `saved UGX ${fmt(spent)}` : `spent UGX ${fmt(spent)}`}</span>
          <span className={over ? 'budget-over' : left > 0 ? 'budget-left' : ''}>
            {due
              ? spent > 0
                ? `spent UGX ${fmt(spent)}`
                : 'nothing due'
              : over
                ? `over by UGX ${fmt(-left)}`
                : savings
                  ? `UGX ${fmt(Math.max(0, left))} to go`
                  : `UGX ${fmt(left)} left`}
          </span>
        </span>
        {own !== null && <span className="item-note">Just this month · usually UGX {fmt(l.period_amount)} {periodInfo(l.period).per}</span>}
        {bills && <LineBillsSummary row={bills} left={left} />}
        {items && (
          <span className={`item-note${items.due ? ' is-warn' : ''}`}>
            {plural(items.count, 'item')}
            {items.due > 0 && ` · ${items.due} to refill soon`}
          </span>
        )}
      </span>
    </button>
  )
}

/** Plan your money by week, month, quarter or year, and see what's left in each line. */
export default function Budget() {
  const { settings } = useAppSettings()
  const personal = usePersonalSettings()
  const { activeSpace, activeSpaceId, refresh } = useSpace()
  const toast = useToast()
  const [view, setViewState] = useState(readView)
  const [anchor, setAnchor] = useState(today)
  const [editing, setEditing] = useState(null) // null | { line } (line null = new)
  const [settingAside, setSettingAside] = useState(false)
  const [openItem, setOpenItem] = useState(null) // null | 'new' | item id
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const setView = (v) => {
    setViewState(v)
    try {
      localStorage.setItem(VIEW_KEY, v)
    } catch {
      /* private mode */
    }
  }

  const range = useMemo(() => periodRange(view, anchor), [view, anchor])
  const planning = useMemo(() => planningRange(view, anchor, today()), [view, anchor])
  const isCurrent = today() >= range.start && today() <= range.end
  const budget = settings.budget
  const { expenses, loading } = useExpensesRange(range.start, range.end)
  // Whole months, so a week knows what its month's income looks like.
  const incomeStart = monthBounds(range.months[0]).start
  const incomeEnd = monthBounds(range.months[range.months.length - 1]).end
  const { entries: monthEntries } = useIncomeRange(incomeStart, incomeEnd)
  const entries = useMemo(
    () => monthEntries.filter((e) => String(e.date) >= range.start && String(e.date) <= range.end),
    [monthEntries, range],
  )
  const { transactions } = useInvestmentsRange(range.start, range.end)
  const { goals } = useSavingsGoals()
  const lastMonth = previousMonth(getCurrentMonth())
  const { expenses: history, loading: historyLoading } = useExpensesHistory(ITEM_HISTORY_MONTHS)
  const itemRows = useMemo(() => trackBudgetItems(budget, history, today()), [budget, history])
  const itemsByLine = useMemo(() => {
    const map = {}
    for (const r of itemRows) {
      const m = (map[r.category] ||= { count: 0, due: 0 })
      m.count += 1
      if (r.state === 'out' || r.state === 'low') m.due += 1
    }
    return map
  }, [itemRows])

  const model = useMemo(() => {
    const byCategory = {}
    for (const e of expenses) byCategory[e.category] = (byCategory[e.category] || 0) + Number(e.amount || 0)
    // Money set aside counts in its savings line. Investments are personal, goals follow the space.
    const spentByCategory = withSetAside(
      byCategory,
      setAsideMoves({ transactions: activeSpaceId ? [] : transactions, goals, settings, start: range.start, end: range.end }),
    )
    // What's logged in a month, plus what hasn't come yet, so a pay cut or a raise shows here too.
    const expected = incomeSummary(settings).total > 0 ? incomeForRange(settings, monthEntries, range, getCurrentMonth()) : 0
    const logged = sumLoggedIncome(entries)
    // Plan against what you expect to earn; a shared profile (no salary) plans against what's logged.
    const income = (expected > 0 ? expected : logged) + sumCarriedOver(entries)
    // Planning can count on pay that hasn't come, but say how much of it isn't money to spend yet.
    const notLogged = expected > 0 && view !== 'week' ? Math.max(0, Math.round(expected - sumLoggedIncome(monthEntries))) : 0
    return { ...buildBudgetView({ budget, range, spentByCategory, income }), incomeIsLogged: !(expected > 0), notLogged }
  }, [expenses, entries, monthEntries, transactions, goals, budget, range, view, settings, activeSpaceId])

  const { bills, error: billsError } = useBills()
  const billRows = useMemo(() => {
    // The view's own expenses plus recent ones, so a bill paid just before the view started still counts as paid.
    const seen = new Map([...history, ...expenses].map((e) => [e.id, e]))
    return billsByLine({ bills, budget, expenses: [...seen.values()], range, today: today() })
  }, [bills, budget, history, expenses, range])
  const noLine = useMemo(() => withoutLine(model.offBudget, bills, budget), [model.offBudget, bills, budget])

  // /budget?line=Rent (from Bills) opens that line, or a new one for bills that have none.
  const [searchParams, setSearchParams] = useSearchParams()
  const wanted = searchParams.get('line')
  useEffect(() => {
    if (!wanted || personal.loading || bills === null) return
    const line = budget.find((b) => b.category === wanted)
    const missing = noLine.find((o) => o.category === wanted && o.bills.length)
    if (line) setEditing({ line })
    else if (missing) setEditing({ line: null, preset: lineForBills(wanted, missing.bills) })
    setSearchParams({}, { replace: true })
  }, [wanted, personal.loading, bills, budget, noLine, setSearchParams])

  const historyFor = useCallback(
    (name) => {
      if (!name) return null
      let last = 0
      let total = 0
      const [y, m] = lastMonth.split('-').map(Number)
      const from = new Date(y, m - 3, 1)
      const first = `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}`
      for (const e of history) {
        const ym = String(e.date).slice(0, 7)
        if (e.category !== name || ym < first || ym > lastMonth) continue
        total += Number(e.amount || 0)
        if (ym === lastMonth) last += Number(e.amount || 0)
      }
      return { lastMonth: Math.round(last), average: Math.round(total / 3) }
    },
    [history, lastMonth],
  )

  const persist = async (nextBudget, rename = null) => {
    if (activeSpace) {
      await saveSharedBudget(activeSpace.id, normalizeBudget(nextBudget))
      await refresh()
    } else {
      const base = rename ? renameBudgetReferences(personal.settings, rename.from, rename.to) : personal.settings
      const { error: err } = await personal.saveSettings({ ...base, budget: nextBudget })
      if (err) throw new Error(err.message || 'Could not save your budget')
    }
    if (rename) await renameCategoryEverywhere(rename.from, rename.to, activeSpaceId)
  }

  const save = async (line) => {
    const original = editing?.line?.category ?? null
    const result = upsertLine(budget, original, line)
    if (result.error) return setError(result.error)
    setBusy(true)
    setError('')
    try {
      const name = line.category.trim()
      await persist(result.budget, original && original !== name ? { from: original, to: name } : null)
      toast(original ? `Saved ${name}` : `Added ${name}`)
      setEditing(null)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    const name = editing?.line?.category
    if (!name) return
    const blocked = activeSpace ? null : lineInUse(personal.settings, name)
    if (blocked) return setError(`Can’t delete ${name}: ${blocked} Change that in Settings first.`)
    const result = removeLine(budget, name)
    if (result.error) return setError(result.error)
    const ok = await confirmAction({
      title: `Delete ${name}?`,
      message: `Past expenses keep their category; they’ll show as not in your budget.${
        editing.line.items?.length ? ' The items you track in it are deleted.' : ''
      }`,
      confirmLabel: 'Delete',
      danger: true,
    })
    if (!ok) return
    setBusy(true)
    try {
      await persist(result.budget)
      toast(`Deleted ${name}`)
      setEditing(null)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const saveBudgetItem = async (category, draft) => {
    const result = saveItem(budget, category, draft)
    if (result.error) {
      setError(result.error)
      return false
    }
    setBusy(true)
    setError('')
    try {
      await persist(result.budget)
      toast(draft.id ? `Updated ${result.item.name}` : `Tracking ${result.item.name}`)
      setOpenItem(result.item.id)
      return true
    } catch (err) {
      setError(err.message)
      return false
    } finally {
      setBusy(false)
    }
  }

  const removeItem = async () => {
    const row = itemRows.find((r) => r.item.id === openItem)
    if (!row) return
    const ok = await confirmAction({
      title: `Stop tracking ${row.item.name}?`,
      message: 'Its plan and what you said was left are deleted. Your expenses stay.',
      confirmLabel: 'Delete',
      danger: true,
    })
    if (!ok) return
    setBusy(true)
    try {
      await persist(deleteItem(budget, row.item.id))
      toast(`Deleted ${row.item.name}`)
      setOpenItem(null)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const showItem = (id) => {
    setError('')
    setOpenItem(id)
  }
  const closeItem = useCallback(() => setOpenItem(null), [])
  const openRow = itemRows.find((r) => r.item.id === openItem) ?? null

  const open = (line) => {
    setError('')
    setEditing({ line })
  }

  const { income, planned, spent, unplanned } = model
  const per = periodInfo(view)
  const plannedPct = income > 0 ? Math.min(100, Math.round((planned / income) * 100)) : 100
  const spentPct = planned > 0 ? Math.min(100, Math.round((spent / planned) * 100)) : 0
  const startYm = range.start.slice(0, 7)
  const ownPlan = !activeSpace && view === 'month' && hasOwnPlan(budget, startYm)

  const backToUsual = async () => {
    setBusy(true)
    try {
      await persist(usualPlan(budget, startYm))
      toast('Back on your usual plan')
    } catch (err) {
      toast({ tone: 'error', message: err.message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page budget-page">
      {settingAside && <SetAsideSheet onClose={() => setSettingAside(false)} />}
      <header className="page-header">
        <div>
          <h1 className="page-title">Budget</h1>
          <p className="page-subtitle">
            {activeSpace && <span className="space-subtitle">{activeSpace.name} · </span>}
            Plan by week, month, quarter or year. Tap a line to change it.
          </p>
        </div>
        <div className="page-header-actions">
          <button type="button" className="budget-btn budget-btn--sm" onClick={() => open(null)}>
            <Plus size={15} /> Add line
          </button>
        </div>
      </header>

      <div className="budget-toolbar">
        <div className="budget-seg budget-seg--views" role="tablist" aria-label="Budget period">
          {PERIODS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={view === p.id}
              className={view === p.id ? 'active' : ''}
              onClick={() => setView(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="budget-nav">
          <button type="button" onClick={() => setAnchor(range.prev)} aria-label={`Previous ${per.label.toLowerCase()}`}>
            <ChevronLeft size={18} />
          </button>
          <span className="budget-nav-label">{range.label}</span>
          <button type="button" onClick={() => setAnchor(range.next)} aria-label={`Next ${per.label.toLowerCase()}`}>
            <ChevronRight size={18} />
          </button>
          {!isCurrent && (
            <button type="button" className="budget-nav-today" onClick={() => setAnchor(today())}>
              Today
            </button>
          )}
        </div>
      </div>

      {isCurrent && <IncomeChangeCard />}
      {ownPlan && (
        <div className="budget-note plan-own">
          <span>{range.label} has its own plan.</span>
          <button type="button" className="budget-btn budget-btn--sm budget-btn--ghost" onClick={() => void backToUsual()} disabled={busy}>
            Use my usual plan
          </button>
        </div>
      )}

      <Card className="budget-summary">
        <div className="budget-summary-head">
          {income <= 0 ? (
            <>
              <span className="budget-summary-big">UGX {fmt(planned)}</span>
              <span className="budget-summary-caption">planned {per.per} · add your income in Settings to see what’s left to plan</span>
            </>
          ) : unplanned >= 0 ? (
            <>
              <span className="budget-summary-big">UGX {fmt(unplanned)}</span>
              <span className="budget-summary-caption">
                {unplanned === 0 ? 'Every shilling has a job 🎯' : `still to plan ${per.per}`}
              </span>
            </>
          ) : (
            <>
              <span className="budget-summary-big budget-over">UGX {fmt(-unplanned)}</span>
              <span className="budget-summary-caption">planned more than you earn {per.per}</span>
            </>
          )}
        </div>
        <div className="budget-summary-stats">
          <div>
            <small>{model.incomeIsLogged ? 'Income logged' : 'Expected income'}</small>
            <b>UGX {fmt(income)}</b>
          </div>
          <div>
            <small>Planned</small>
            <b>UGX {fmt(planned)}</b>
          </div>
          <div>
            <small>Spent and saved</small>
            <b className={spent > planned ? 'budget-over' : ''}>UGX {fmt(spent)}</b>
          </div>
          {!loading && !historyLoading && billRows.toPay > 0 && (
            <div>
              <small>Bills to pay</small>
              <b>UGX {fmt(billRows.toPay)}</b>
            </div>
          )}
        </div>
        <div className="budget-summary-bars">
          <span className="budget-bar budget-bar--lg" title="Planned out of income">
            <i style={{ width: `${plannedPct}%`, background: unplanned < 0 ? 'var(--red)' : 'var(--accent)' }} />
          </span>
          <span className="budget-bar budget-bar--lg" title="Spent out of planned">
            <i style={{ width: `${spentPct}%`, background: spent > planned ? 'var(--red)' : 'var(--green)' }} />
          </span>
        </div>
        <div className="budget-summary-legend">
          <span><i style={{ background: 'var(--accent)' }} /> planned of income</span>
          <span><i style={{ background: 'var(--green)' }} /> spent and saved of planned</span>
        </div>
        {!loading && model.notLogged > 0 && (
          <p className="budget-summary-caption">
            UGX {fmt(model.notLogged)} of this income isn&rsquo;t logged, so it isn&rsquo;t money to spend yet.{' '}
            <Link to="/income" className="inline-link">Log income</Link>
          </p>
        )}
      </Card>

      {activeSpace && (
        <p className="budget-note">
          You’re editing {activeSpace.name}’s shared budget. Everyone in it plans against these lines.
        </p>
      )}

      {billsError && <p className="budget-note">Couldn’t load your bills, so they’re not shown here: {billsError}</p>}

      {loading ? (
        <Spinner />
      ) : (
        <>
          {!historyLoading && budget.length > 0 && (
            <BudgetItems rows={itemRows} planning={planning} today={today()} onOpen={(row) => showItem(row.item.id)} onAdd={() => showItem('new')} />
          )}
          {model.groups.map((g) => (
            <section key={g.id} className="budget-group" aria-labelledby={`budget-group-${g.id}`}>
              <div className="budget-group-head">
                <div>
                  <h2 id={`budget-group-${g.id}`}>{g.label}</h2>
                  <p>{g.hint}</p>
                </div>
                <span>
                  UGX {fmt(g.spent)} <small>of {fmt(g.planned)}</small>
                </span>
              </div>
              <div className="budget-lines">
                {g.lines.map((row) => (
                  <LineRow
                    key={row.line.category}
                    row={row}
                    view={view}
                    rangeStartYm={startYm}
                    bills={historyLoading ? null : billRows.byLine[row.line.category]}
                    items={historyLoading ? null : itemsByLine[row.line.category]}
                    onOpen={open}
                  />
                ))}
              </div>
              {g.id === 'savings' && (
                <button type="button" className="budget-btn budget-btn--sm budget-btn--ghost budget-group-aside" onClick={() => setSettingAside(true)}>
                  <Plus size={15} /> Save money
                </button>
              )}
            </section>
          ))}

          {noLine.length > 0 && (
            <section className="budget-group budget-group--off" aria-labelledby="budget-off">
              <div className="budget-group-head">
                <div>
                  <h2 id="budget-off">Not in your budget</h2>
                  <p>Spending and bills in categories without a line. Add one to plan for them.</p>
                </div>
                <span>UGX {fmt(model.offBudgetTotal)}</span>
              </div>
              <div className="budget-lines">
                {noLine.map((o) => (
                  <button
                    key={o.category}
                    type="button"
                    className="budget-line budget-line--off"
                    onClick={() => {
                      setError('')
                      setEditing({
                        line: null,
                        preset: o.bills.length
                          ? lineForBills(o.category, o.bills)
                          : { category: o.category, type: o.category === GOALS_LINE ? 'savings' : 'variable', amount: 0 },
                      })
                    }}
                  >
                    <span className="budget-line-emoji" aria-hidden>{categoryEmoji(o.category)}</span>
                    <span className="budget-line-main">
                      <span className="budget-line-top">
                        <strong>{o.category}</strong>
                        {o.spent > 0 && <span className="budget-line-planned">UGX {fmt(o.spent)}</span>}
                      </span>
                      <span className="budget-line-bottom">
                        <span>
                          {o.bills.length
                            ? o.bills.map((b) => `${b.name}, UGX ${fmt(b.amount)} ${frequencyLabel(b)}`).join(' · ')
                            : `${o.category === GOALS_LINE ? 'saved' : 'spent'} this ${per.label.toLowerCase()}`}
                        </span>
                        <span className="budget-left">
                          <Plus size={13} /> Add as a line
                        </span>
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {model.groups.length === 0 && (
            <Card className="budget-empty">
              <PieChart size={28} />
              <p>No budget lines yet. Add what you spend on, and how often.</p>
              <button type="button" className="budget-btn" onClick={() => open(null)}>
                <Plus size={15} /> Add your first line
              </button>
            </Card>
          )}
        </>
      )}

      {editing && (
        <BudgetLineSheet
          key={editing.line?.category ?? editing.preset?.category ?? 'new'}
          line={editing.line ?? editing.preset ?? null}
          isNew={!editing.line}
          usedColors={budget.map((b) => b.color)}
          ownMonth={view === 'month' && editing.line && monthOverride(editing.line, startYm) !== null ? { ym: startYm, label: range.label } : null}
          bills={editing.line && !historyLoading ? billRows.byLine[editing.line.category] : null}
          itemsMonthly={normalizeItems(editing.line?.items).reduce((s, i) => s + monthlyCost(i), 0)}
          history={historyFor(editing.line?.category ?? editing.preset?.category)}
          busy={busy}
          error={error}
          onSave={save}
          onDelete={remove}
          onClose={() => setEditing(null)}
        />
      )}

      {(openItem === 'new' || openRow) && (
        <BudgetItemSheet
          key={openItem}
          row={openRow}
          lines={budget.filter((b) => b.type !== 'savings' || b.category === openRow?.category)}
          budget={budget}
          expenses={history}
          planning={planning}
          today={today()}
          busy={busy}
          error={error}
          onSave={saveBudgetItem}
          onDelete={removeItem}
          onClose={closeItem}
        />
      )}
    </div>
  )
}
