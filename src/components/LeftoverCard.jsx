import { useMemo, useState } from 'react'
import { useAppSettings } from '../context/useAppSettings'
import { useAuth } from '../context/useAuth'
import { useSpace } from '../context/useSpace'
import { useToast } from '../context/toastContext'
import { celebrate } from '../lib/celebrate'
import { categoryEmoji, DEFAULT_EMOJI } from '../lib/categoryEmoji'
import { fmt } from '../lib/constants'
import { investmentRow, saveIncomeEntry, saveInvestmentRows } from '../lib/entryMoves'
import { useExpenses, useIncome, useInvestments } from '../lib/hooks'
import { isCarryOver, monthIncomeView } from '../lib/income'
import { checkSplit, leftoverRecords, monthLeftover, shouldOfferLeftover } from '../lib/leftover'
import { addContribution } from '../lib/savingsGoals'
import { movesInMonth, setAsideMoves } from '../lib/setAside'
import { hasFlag, setFlag } from '../lib/userFlags'
import { Btn, Card } from './UI'

const monthName = (month) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleString(undefined, { month: 'long' })
}

const doneKey = (userId, spaceId, month) => `leftover-done:${userId}:${spaceId || 'mine'}:${month}`

/**
 * "You had UGX X left in November — where should it go?"
 * Split it between open savings goals, investments (personal only) and this month.
 *
 * @param {string}  fromMonth  the finished month whose leftover this is, 'YYYY-MM'
 * @param {string}  intoMonth  the current month (where a carry-over lands)
 * @param {boolean} viewing    true when that past month is open on the Dashboard: offer it any time
 * @param {Array}   goals      open savings goals in this space, each with `progress`
 * @param {Array}   allGoals   every goal in this space, for what was already set aside
 */
export default function LeftoverCard({ fromMonth, intoMonth, viewing = false, goals = [], allGoals = [] }) {
  const { settings } = useAppSettings()
  const { user } = useAuth()
  const { activeSpaceId } = useSpace()
  const toast = useToast()
  const prev = fromMonth
  const prevName = monthName(prev)
  const thisName = monthName(intoMonth)

  const { expenses, loading } = useExpenses(prev)
  const { entries, loading: incomeLoading } = useIncome(prev)
  const { transactions, loading: invLoading } = useInvestments(prev)
  // A carry-over made on another device shows up as income in the current month.
  const { entries: currentIncome } = useIncome(intoMonth)
  const moves = useMemo(
    () => movesInMonth(setAsideMoves({ transactions: activeSpaceId ? [] : transactions, goals: allGoals, settings }), prev),
    [activeSpaceId, transactions, allGoals, settings, prev],
  )

  const leftover = useMemo(
    () => monthLeftover({ incomeBasis: monthIncomeView(settings, entries).basis, expenses, moves }),
    [settings, entries, expenses, moves],
  )

  const key = user?.id ? doneKey(user.id, activeSpaceId, prev) : null
  const [doneNow, setDoneNow] = useState(false)
  const carriedElsewhere = currentIncome.some((e) => isCarryOver(e) && String(e.description).includes(prevName))
  const handled = doneNow || carriedElsewhere || (key && hasFlag(key))

  const [open, setOpen] = useState(false)
  const [total, setTotal] = useState('')
  const [amounts, setAmounts] = useState({})
  const [investName, setInvestName] = useState('Savings')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Animation states: a short thank-you after saving, a slide-away when leaving it, a pulse on "+ rest".
  const [celebrating, setCelebrating] = useState(null)
  const [leaving, setLeaving] = useState(false)
  const [pulse, setPulse] = useState(null)

  if (celebrating) {
    return (
      <Card className="leftover-card leftover-done">
        <div className="leftover-coins" aria-hidden>
          {['💰', '🪙', '✨', '🪙', '💰'].map((c, i) => (
            <span key={i} style={{ '--i': i }}>{c}</span>
          ))}
        </div>
        <strong>UGX {fmt(celebrating.amount)} put to work 🎉</strong>
        <span>{celebrating.where}</span>
      </Card>
    )
  }
  if (loading || incomeLoading || invLoading || !key) return null
  if (!shouldOfferLeftover({ fromMonth, leftover, handled, viewing })) return null

  const totalValue = total === '' ? leftover : Number(total)
  const split = checkSplit(totalValue, amounts)
  const setAmount = (k, v) => setAmounts((a) => ({ ...a, [k]: v }))
  const fillRest = (k) => {
    setAmount(k, String((Number(amounts[k]) || 0) + split.rest))
    setPulse(k)
    setTimeout(() => setPulse((p) => (p === k ? null : p)), 500)
  }

  const finish = (message) => {
    setFlag(key)
    setDoneNow(true)
    if (message) toast(message)
  }
  // "Leave it": slide the card away, then hide it.
  const leave = () => {
    setLeaving(true)
    setTimeout(() => finish(`Okay — ${prevName}'s leftover stays where it is`), 260)
  }

  const save = async () => {
    if (!split.ok) return setError(split.error)
    setBusy(true)
    setError('')
    const recs = leftoverRecords({ fromMonth, intoMonth, amounts, goals: goals.map((g) => g.goal), spaceId: activeSpaceId, investmentName: investName.trim() || 'Savings', emergencyName: settings.emergency_category })
    const done = []
    try {
      for (const c of recs.contributions) {
        await addContribution(c.goal, { amount: c.amount, date: c.date, note: c.note })
        done.push(`goal:${c.goal.id}`)
      }
      if (recs.investment) {
        const { error: e } = await saveInvestmentRows([investmentRow(recs.investment)])
        if (e) throw new Error(e.message)
        done.push('invest')
      }
      if (recs.emergency) {
        const { error: e } = await saveInvestmentRows([investmentRow(recs.emergency)])
        if (e) throw new Error(e.message)
        done.push('emergency')
      }
      if (recs.carry) {
        const { error: e } = await saveIncomeEntry(recs.carry)
        if (e) throw new Error(e.message)
        done.push('carry')
      }
      celebrate()
      const where = [
        ...recs.contributions.map((c) => c.goal.name),
        recs.emergency && recs.emergency.asset,
        recs.investment && (recs.investment.asset || 'Investments'),
        recs.carry && `${thisName}'s spending`,
      ].filter(Boolean)
      finish(null)
      // Show the thank-you for a moment, then let the card go.
      setCelebrating({ amount: split.assigned, where: `Sent to ${where.join(', ')}.` })
      setTimeout(() => setCelebrating(null), 3200)
      toast(`UGX ${fmt(split.assigned)} put to work 🎉`)
    } catch (err) {
      // Keep what failed so a retry doesn't save the rest twice.
      setAmounts((a) => Object.fromEntries(Object.entries(a).filter(([k]) => !done.includes(k))))
      setError(err.message || 'Could not save that')
    } finally {
      setBusy(false)
    }
  }

  if (!open) {
    return (
      <Card className={`leftover-card leftover-panel${leaving ? ' is-leaving' : ''}`}>
        <div className="leftover-teaser">
          <span className="leftover-emoji" aria-hidden>💰</span>
          <div className="leftover-teaser-text">
            <strong>You had UGX {fmt(leftover)} left in {prevName}</strong>
            <span>Give it a job: a goal, an investment, or more to spend in {thisName}.</span>
          </div>
        </div>
        <div className="leftover-actions">
          <Btn onClick={() => setOpen(true)}>Decide where it goes</Btn>
          <Btn variant="ghost" onClick={leave}>
            Leave it
          </Btn>
        </div>
      </Card>
    )
  }

  let rowIndex = 0
  const row = (k, emoji, title, hint) => (
    <div className="leftover-row" key={k} style={{ '--i': rowIndex++ }}>
      <span className="leftover-row-emoji" aria-hidden>{emoji}</span>
      <div className="leftover-row-text">
        <strong>{title}</strong>
        {hint && <span>{hint}</span>}
      </div>
      <input
        type="number"
        inputMode="numeric"
        min={0}
        placeholder="0"
        value={amounts[k] ?? ''}
        className={pulse === k ? 'is-filled' : undefined}
        onChange={(e) => setAmount(k, e.target.value)}
        aria-label={`Amount for ${title}`}
      />
      <button type="button" className="leftover-rest" onClick={() => fillRest(k)} disabled={!split.rest}>
        + rest
      </button>
    </div>
  )

  return (
    <Card className="leftover-card leftover-panel leftover-panel--open">
      <div className="leftover-teaser">
        <span className="leftover-emoji" aria-hidden>💰</span>
        <div className="leftover-teaser-text">
          <strong>Where should {prevName}&rsquo;s leftover go?</strong>
          <span>Check your mobile money or bank balance first — spending you didn&rsquo;t log makes this look bigger.</span>
        </div>
      </div>

      <label className="leftover-total">
        <span>Left over</span>
        <input
          type="number"
          inputMode="numeric"
          min={0}
          value={total === '' ? String(leftover) : total}
          onChange={(e) => setTotal(e.target.value)}
        />
      </label>

      <div className="leftover-rows">
        {goals.map(({ goal, progress }) => {
          const emoji = categoryEmoji(goal.name)
          return row(
            `goal:${goal.id}`,
            emoji === DEFAULT_EMOJI ? '🎯' : emoji,
            goal.name,
            `UGX ${fmt(progress.remaining)} to go`,
          )
        })}
        {!activeSpaceId && row('emergency', '🛟', settings.emergency_category, 'Set aside for a rainy day')}
        {!activeSpaceId && (
          <div className="leftover-row-wrap">
            {row('invest', '📈', 'Investments', 'Logged as money put in')}
            {Number(amounts.invest) > 0 && (
              <input
                className="leftover-invest-name"
                value={investName}
                onChange={(e) => setInvestName(e.target.value)}
                placeholder="Where — e.g. Sanlam, SACCO"
                aria-label="Which investment"
              />
            )}
          </div>
        )}
        {row('carry', '🔁', `Spend it in ${thisName}`, `Adds to ${thisName}'s left to spend`)}
      </div>

      <p className={split.ok || !split.assigned ? 'leftover-summary' : 'leftover-summary leftover-summary--warn'}>
        {split.assigned > totalValue
          ? split.error
          : split.rest > 0
            ? `UGX ${fmt(split.rest)} not given a job stays where it is.`
            : 'Every shilling has a job. 🙌'}
      </p>
      {error && <p className="form-note form-note-warn">{error}</p>}

      <div className="leftover-actions">
        <Btn onClick={save} disabled={busy || !split.ok}>{busy ? 'Saving…' : `Put UGX ${fmt(split.assigned)} to work`}</Btn>
        <Btn variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
          Back
        </Btn>
      </div>
    </Card>
  )
}
