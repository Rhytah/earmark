import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts'
import { BarChart3, Camera, List, PieChart, Plus, Wallet, X } from 'lucide-react'
import { useAppSettings } from '../context/useAppSettings'
import { useAuth } from '../context/useAuth'
import { useSpace } from '../context/useSpace'
import { firstNameOf } from '../lib/userDisplay'
import { useCountUp } from '../lib/useCountUp'
import { celebrateOnce } from '../lib/celebrate'
import { categoryEmoji, DEFAULT_EMOJI } from '../lib/categoryEmoji'
import { pickDashboardWin } from '../lib/dashboardWins'
import { pickTopGoal, spendingAllowance } from '../lib/dashboardPace'
import { listSavingsGoals } from '../lib/savingsGoals'
import { GOAL_STATUS, goalProgress } from '../lib/savingsProgress'
import { useExpenses, useIncome, useInvestments, useTrackerLogsBatch, useExpensesHistory } from '../lib/hooks'
import { budgetLineAmount, fmt, getCurrentMonth } from '../lib/constants'
import { monthIncomeView } from '../lib/income'
import { computeTrackerSummary, enabledTrackers, getTrackerIcon } from '../lib/trackers'
import { buildSpendingProfile } from '../lib/spendingProfile'
import { useSpendingGamification } from '../lib/useSpendingGamification'
import SpendingProfileGame from '../components/SpendingProfileGame'
import SpendingInsightsCard from '../components/SpendingInsightsCard'
import { buildSpendingInsights } from '../lib/spendingInsights'
import TrackReminderBanner from '../components/TrackReminderBanner'
import SettleUpCard from '../components/SettleUpCard'
import UpcomingBillsCard from '../components/UpcomingBillsCard'
import MonthReviewCard from '../components/MonthReviewCard'
import LeftoverCard from '../components/LeftoverCard'
import { previousMonth } from '../lib/monthReview'
import { Card, ProgressBar, SectionTitle, Badge, MonthPicker, Spinner } from '../components/UI'

// Spending personality and badges are yours: everything you logged, in any space.
const MINE = { space: 'mine' }

const CustomTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null
  return (
    <div className="chart-tooltip">
      <div className="chart-tooltip-title">{label}</div>
      {payload.map(p => (
        <div key={p.name} style={{ color: p.color }}>
          {p.name}: UGX {fmt(p.value)}
        </div>
      ))}
    </div>
  )
}

const compactFmt = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 2 })

function greetingFor(date = new Date()) {
  const h = date.getHours()
  if (h < 5) return 'Up late'
  if (h < 12) return 'Good morning'
  if (h < 17) return 'Good afternoon'
  return 'Good evening'
}

/** One-line read on the month: pace of spending vs. how far through the month we are. */
function monthMood({ month, used, income, remaining }) {
  const [y, m] = month.split('-').map(Number)
  const now = new Date()
  const isCurrent = now.getFullYear() === y && now.getMonth() + 1 === m
  const label = new Date(y, m - 1, 1).toLocaleString(undefined, { month: 'long' })
  if (!income) return { emoji: '👋', text: `Add your income in Settings to see how ${label} is going.` }
  if (remaining < 0) return { emoji: '😬', text: `You've spent more than you earned in ${label}.` }
  const usedPct = used / income
  if (!isCurrent) {
    return usedPct <= 0.9
      ? { emoji: '🎉', text: `${label} closed with ${Math.round((1 - usedPct) * 100)}% of income left.` }
      : { emoji: '👀', text: `${label} was tight — ${Math.round(usedPct * 100)}% of income used.` }
  }
  const pace = now.getDate() / new Date(y, m, 0).getDate()
  if (usedPct < pace - 0.1) return { emoji: '🎉', text: `Ahead of pace — ${label} is ${Math.round(pace * 100)}% done, you've used ${Math.round(usedPct * 100)}%.` }
  if (usedPct <= pace + 0.1) return { emoji: '👍', text: `Right on pace for ${label}.` }
  return { emoji: '⚠️', text: `Spending faster than the month — ${Math.round(usedPct * 100)}% used with ${Math.round((1 - pace) * 100)}% of ${label} to go.` }
}

const usageColor = (pct) => (pct > 100 ? 'var(--red)' : pct > 85 ? 'var(--amber)' : 'var(--green)')

/** One thick bar: share of the month's income used so far. */
function UsageBar({ pct, used, income, money }) {
  const clamped = Math.max(0, Math.min(100, pct))
  return (
    <div className="dashboard-usage">
      <div
        className="dashboard-usage-track"
        role="progressbar"
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Share of income used"
      >
        <div className="dashboard-usage-fill" style={{ width: `${clamped}%`, background: usageColor(pct) }} />
      </div>
      <div className="dashboard-usage-foot">
        <span style={{ color: usageColor(pct) }}>{Math.round(pct)}% used</span>
        <span>
          UGX {money(used)} of {money(income)}
        </span>
      </div>
    </div>
  )
}

/** "Today" and "This week": what's left of the month spread over the days to go. */
function AllowanceTiles({ allowance, money }) {
  return (
    <div className="dashboard-allowances" aria-label="What you can spend">
      <AllowanceTile label="Today" {...allowance.day} money={money} />
      <AllowanceTile label="This week" {...allowance.week} money={money} />
    </div>
  )
}

function AllowanceTile({ label, budget, spent, money }) {
  const shown = useCountUp(budget)
  const over = spent > budget
  return (
    <div className="dashboard-allowance">
      <span className="dashboard-allowance-label">{label}</span>
      <strong>UGX {money(shown)}</strong>
      <small style={over ? { color: 'var(--red)' } : undefined}>
        {over ? `over by ${money(spent - budget)}` : `spent ${money(spent)}`}
      </small>
      <ProgressBar value={spent} max={budget || 1} color="var(--accent)" height={6} />
    </div>
  )
}

/** The open savings goal closest to done. */
function TopGoalCard({ goal, progress, money }) {
  const saved = useCountUp(progress.saved)
  const emoji = categoryEmoji(goal.name)
  const status = GOAL_STATUS[progress.status]
  return (
    <Link to="/goals" className="ui-card dashboard-goal dashboard-section">
      <div className="dashboard-budget-head">
        <SectionTitle>Savings goal</SectionTitle>
        <span className="dashboard-goal-status" style={{ color: status?.color }}>{status?.label}</span>
      </div>
      <div className="dashboard-goal-body">
        <span className="dashboard-goal-emoji" style={{ '--cat': goal.color }} aria-hidden>
          {emoji === DEFAULT_EMOJI ? '🎯' : emoji}
        </span>
        <div className="dashboard-goal-main">
          <div className="dashboard-goal-name">{goal.name}</div>
          <div className="dashboard-goal-amount">
            <strong>UGX {money(saved)}</strong> <span>of {money(goal.target)}</span>
          </div>
        </div>
        <span className="dashboard-goal-pct">{progress.pct}%</span>
      </div>
      <ProgressBar value={progress.saved} max={Number(goal.target) || 1} color={goal.color || 'var(--accent)'} height={8} />
    </Link>
  )
}

const winDismissKey = (key) => `earmark:win-dismissed:${key}`

function isWinDismissed(key) {
  try {
    return Boolean(localStorage.getItem(winDismissKey(key)))
  } catch {
    return false
  }
}

/** A small win, shown until dismissed. Big ones also get confetti, once. */
function WinCard({ win, onDismiss }) {
  // Slide away before unmounting.
  const [leaving, setLeaving] = useState(false)
  const close = () => {
    setLeaving(true)
    setTimeout(onDismiss, 220)
  }
  return (
    <div className={`dashboard-win dashboard-win--${win.id}${leaving ? ' is-leaving' : ''}`} role="status">
      <span className="dashboard-win-emoji" aria-hidden>{win.emoji}</span>
      <div className="dashboard-win-body">
        <strong>{win.title}</strong>
        <span>{win.text}</span>
      </div>
      <button type="button" className="dashboard-win-close" onClick={close} aria-label="Dismiss">
        <X size={16} />
      </button>
    </div>
  )
}

/** Neutral bar colour for budget targets — readable in light and dark themes. */
const BUDGET_BAR = '#94a3b866'

function useIsNarrow(query = '(max-width: 640px)') {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const onChange = (e) => setNarrow(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [query])
  return narrow
}

export default function Dashboard() {
  const { settings } = useAppSettings()
  const isNarrow = useIsNarrow()
  const { user } = useAuth()
  const firstName = firstNameOf(user)
  const { budget } = settings
  const [month, setMonth] = useState(getCurrentMonth())
  const { entries: incomeEntries } = useIncome(month)
  const income = useMemo(() => monthIncomeView(settings, incomeEntries), [settings, incomeEntries])
  const monthlyIncome = income.basis
  const trackers = useMemo(() => enabledTrackers(settings.trackers), [settings.trackers])
  const trackerIds = useMemo(() => trackers.map((t) => t.id), [trackers])
  const { expenses, loading } = useExpenses(month)
  const { expenses: profileExpenses, loading: historyLoading } = useExpensesHistory(6, month, MINE)
  const { transactions: personalTransactions } = useInvestments(month)
  const { activeSpaceId, activeSpace } = useSpace()
  // Investments are personal; a shared profile's month is just its income and spending.
  const transactions = useMemo(() => (activeSpaceId ? [] : personalTransactions), [activeSpaceId, personalTransactions])
  const { logsByTracker, loading: trackersLoading } = useTrackerLogsBatch(month, trackerIds)

  const trackerSummaries = useMemo(
    () =>
      trackers.map((tracker) => ({
        tracker,
        stats: computeTrackerSummary(tracker, logsByTracker[tracker.id] || [], {
          month,
          budgetAmount: budgetLineAmount(budget, tracker.budget_category),
          expenses,
        }),
      })),
    [trackers, logsByTracker, month, budget, expenses],
  )

  const { totalSpend, remaining, byCategory, chartData, otherSpend, offBudget } = useMemo(() => {
    const totalSpend = expenses.reduce((s, e) => s + (e.amount || 0), 0)
    const investedOutflow = transactions
      .filter((t) => ['buy', 'deposit'].includes(t.tx_type))
      .reduce((sum, t) => sum + Math.abs(Number(t.amount || 0)), 0)
    const remaining = monthlyIncome - totalSpend - investedOutflow

    const spendMap = {}
    expenses.forEach((e) => {
      spendMap[e.category] = (spendMap[e.category] || 0) + e.amount
    })

    const budgetNames = new Set(budget.map((b) => b.category))
    const otherSpend = Object.entries(spendMap)
      .filter(([cat]) => !budgetNames.has(cat))
      .reduce((sum, [, amt]) => sum + amt, 0)

    // Where the off-budget spend came from, so the hint matches this user's setup.
    const offBudget = { sheet: 0, other: 0, categories: [] }
    const offBudgetCats = new Set()
    expenses.forEach((e) => {
      if (budgetNames.has(e.category)) return
      if (e.source === 'google_sheet') offBudget.sheet += e.amount || 0
      else offBudget.other += e.amount || 0
      if (e.category) offBudgetCats.add(e.category)
    })
    offBudget.categories = [...offBudgetCats].sort((a, b) => a.localeCompare(b))

    // The investments budget line also counts money put in on the Investments page,
    // so it agrees with "Invested" in the summary above.
    const investmentsCategory = settings.investments_category
    const byCategory = budget.map((b) => {
      const fromInvestments = b.category === investmentsCategory ? investedOutflow : 0
      const actual = (spendMap[b.category] || 0) + fromInvestments
      return {
        ...b,
        actual,
        fromInvestments,
        variance: b.amount - actual,
        pct: b.amount > 0 ? Math.round((actual / b.amount) * 100) : 0,
      }
    })

    if (otherSpend > 0) {
      byCategory.push({
        category: 'Other (not in budget)',
        amount: 0,
        type: 'unbudgeted',
        color: 'var(--muted)',
        actual: otherSpend,
        variance: -otherSpend,
        pct: 100,
      })
    }

    const chartData = byCategory.map((b) => ({
      name: b.category === 'Other (not in budget)' ? 'Other' : b.category.replace(/ & .*/, ''),
      Budget: b.amount,
      Actual: b.actual,
      color: b.color,
    }))

    return { totalSpend, remaining, byCategory, chartData, otherSpend, offBudget }
  }, [expenses, monthlyIncome, budget, transactions, settings.investments_category])

  const [budgetView, setBudgetView] = useState('list')
  const [spendTab, setSpendTab] = useState('budget')
  const [showAllCategories, setShowAllCategories] = useState(false)
  // Most urgent first: over budget, then closest to the limit, then biggest spend.
  const sortedCategories = useMemo(() => {
    const rank = (c) => (c.type === 'unbudgeted' ? 1 : c.amount > 0 ? c.actual / c.amount : c.actual > 0 ? 2 : 0)
    return [...byCategory].sort((a, b) => rank(b) - rank(a) || b.actual - a.actual)
  }, [byCategory])
  const CATEGORY_PREVIEW = 5
  const visibleCategories = showAllCategories ? sortedCategories : sortedCategories.slice(0, CATEGORY_PREVIEW)
  const hiddenCount = sortedCategories.length - CATEGORY_PREVIEW
  const investedThisMonth = transactions
    .filter((t) => t.tx_type === 'buy' || t.tx_type === 'deposit')
    .reduce((sum, t) => sum + Math.abs(Number(t.amount || 0)), 0)
  const incomeUsed = totalSpend + investedThisMonth
  const usedPct = monthlyIncome > 0 ? (incomeUsed / monthlyIncome) * 100 : 0
  const animatedRemaining = useCountUp(remaining)
  // Stat tiles are narrow on phones; use 3.45M-style amounts there.
  const money = (n) => (isNarrow ? compactFmt.format(n) : fmt(n))
  const mood = monthMood({ month, used: incomeUsed, income: monthlyIncome, remaining })
  const monthLabel = new Date(`${month}-01T00:00:00`).toLocaleString(undefined, { month: 'long' })
  const allowance = useMemo(
    () => (loading ? null : spendingAllowance({ month, income: monthlyIncome, remaining, expenses })),
    [loading, month, monthlyIncome, remaining, expenses],
  )

  const [goals, setGoals] = useState([])
  useEffect(() => {
    let cancelled = false
    const load = () =>
      listSavingsGoals(activeSpaceId)
        .then((rows) => !cancelled && setGoals(rows))
        .catch(() => !cancelled && setGoals([]))
    load()
    window.addEventListener('earmark:goals-changed', load)
    return () => {
      cancelled = true
      window.removeEventListener('earmark:goals-changed', load)
    }
  }, [activeSpaceId])
  const topGoal = useMemo(() => pickTopGoal(goals, (g) => goalProgress(g, g.savings_contributions)), [goals])
  // Open goals, closest to done first — the places a leftover can go.
  const openGoals = useMemo(
    () =>
      goals
        .filter((g) => !g.archived)
        .map((goal) => ({ goal, progress: goalProgress(goal, goal.savings_contributions) }))
        .filter((x) => x.progress.status !== 'done')
        .sort((a, b) => b.progress.pct - a.progress.pct)
        .slice(0, 3),
    [goals],
  )

  // One small win at a time: a month closed in the green, every category under
  // its limit, a no-spend day. Shown until dismissed; the big ones get confetti once.
  const win = useMemo(
    () =>
      loading
        ? null
        : pickDashboardWin({ month, income: monthlyIncome, remaining, categories: byCategory, expenses }),
    [loading, month, monthlyIncome, remaining, byCategory, expenses],
  )
  const winKey = win && user?.id ? `${user.id}:${activeSpaceId || 'mine'}:${win.key}` : null
  const [dismissedWin, setDismissedWin] = useState(null)
  const showWin = Boolean(winKey) && dismissedWin !== winKey && !isWinDismissed(winKey)
  useEffect(() => {
    if (!showWin || !win?.confetti) return
    // Keep the old key for closed months so nobody gets the same confetti twice.
    celebrateOnce(win.id === 'month-closed' && !activeSpaceId ? `${user.id}:${month}` : winKey)
  }, [showWin, win, winKey, activeSpaceId, user?.id, month])
  const dismissWin = () => {
    try {
      localStorage.setItem(winDismissKey(winKey), '1')
    } catch {
      // storage unavailable — hide for this visit only
    }
    setDismissedWin(winKey)
  }

  const spendingProfile = useMemo(
    () => buildSpendingProfile(profileExpenses, { salary: monthlyIncome, budget }),
    [profileExpenses, monthlyIncome, budget],
  )

  const spendingGame = useSpendingGamification(spendingProfile)

  const spendingInsights = useMemo(
    () =>
      buildSpendingInsights(profileExpenses, {
        month,
        income: monthlyIncome,
        colors: Object.fromEntries(budget.map((b) => [b.category, b.color])),
      }),
    [profileExpenses, month, monthlyIncome, budget],
  )

  return (
    <div className="page dashboard-page">
      <header className="page-header">
        <div>
          <h1 className="page-title">
            {greetingFor()}
            {firstName ? `, ${firstName}` : ''} <span className="wave" aria-hidden>👋</span>
          </h1>
        </div>
        <div className="page-header-actions">
          <MonthPicker value={month} onChange={setMonth} />
        </div>
      </header>

      {/* 1 · Overview: how the month is going, in one card. */}
      <Card className="dashboard-hero">
        <div className="dashboard-hero-label">{remaining < 0 ? 'Over your income by' : 'Left to spend'}</div>
        <div className="dashboard-hero-amount" style={{ color: remaining < 0 ? 'var(--red)' : 'var(--green)' }}>
          UGX {fmt(Math.abs(animatedRemaining))}
        </div>
        <p className="dashboard-hero-mood">
          <span aria-hidden>{mood.emoji}</span> {mood.text}
        </p>
        {monthlyIncome > 0 && <UsageBar pct={usedPct} used={incomeUsed} income={monthlyIncome} money={money} />}
        {allowance && <AllowanceTiles allowance={allowance} money={money} />}
        <div className="dashboard-hero-stats">
          <Link to="/income" className="dashboard-hero-stat">
            <span>
              Income {income.hasLogged ? '' : '(expected)'}
              {income.carried > 0 ? ' + carried' : ''}
            </span>
            <strong>{money(monthlyIncome)}</strong>
          </Link>
          <Link to="/expenses" className="dashboard-hero-stat">
            <span>
              Spent · {expenses.length} item{expenses.length === 1 ? '' : 's'}
            </span>
            <strong style={{ color: totalSpend > monthlyIncome * 0.8 ? 'var(--red)' : undefined }}>{money(totalSpend)}</strong>
          </Link>
          {!activeSpaceId && (
            <Link to="/investments" className="dashboard-hero-stat">
              <span>Invested</span>
              <strong>{money(investedThisMonth)}</strong>
            </Link>
          )}
        </div>
      </Card>

      {showWin && <WinCard win={win} onDismiss={dismissWin} />}

      <div className="dashboard-quick-actions">
        <Link to="/expenses?add=1" className="dashboard-quick-action" style={{ '--qa': 'var(--accent)' }}>
          <span className="dashboard-quick-icon"><Plus size={18} /></span>
          <span>Add expense</span>
        </Link>
        <Link to="/income" className="dashboard-quick-action" style={{ '--qa': 'var(--green)' }}>
          <span className="dashboard-quick-icon"><Wallet size={18} /></span>
          <span>Log income</span>
        </Link>
        <Link to="/expenses?scan=1" className="dashboard-quick-action" style={{ '--qa': 'var(--purple)' }}>
          <span className="dashboard-quick-icon"><Camera size={18} /></span>
          <span>Scan receipt</span>
        </Link>
        <Link to="/reports" className="dashboard-quick-action" style={{ '--qa': 'var(--amber)' }}>
          <span className="dashboard-quick-icon"><PieChart size={18} /></span>
          <span>Reports</span>
        </Link>
      </div>

      {/* 2 · Needs your attention. Each card hides itself when there is nothing
          to do, and the whole group (with its heading) disappears when empty. */}
      <section className="dashboard-group dashboard-attention" aria-label="Needs your attention">
        {month === getCurrentMonth() ? (
          <LeftoverCard fromMonth={previousMonth(month)} intoMonth={month} goals={openGoals} />
        ) : (
          month < getCurrentMonth() && (
            <LeftoverCard key={month} fromMonth={month} intoMonth={getCurrentMonth()} viewing goals={openGoals} />
          )
        )}
        <TrackReminderBanner />
        {activeSpace && <SettleUpCard profile={activeSpace} compact />}
        <UpcomingBillsCard />
        {month === getCurrentMonth() && new Date().getDate() <= 7 && (
          <MonthReviewCard month={previousMonth(month)} compact />
        )}
      </section>

      {/* 3 · Where the money went this month. */}
      <section className="dashboard-group">
        <div className="dashboard-heading">
          <h2>{monthLabel} spending</h2>
          <Link to={`/expenses?month=${month}`} className="inline-link">All expenses</Link>
        </div>
      <Card className="dashboard-section">
        <div className="dashboard-budget-head">
          <div className="dashboard-budget-toggle" role="tablist" aria-label="Spending view">
            {[['budget', 'Budget'], ['buy', 'What you buy'], ['habits', 'Habits']].map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={spendTab === id}
                className={spendTab === id ? 'active' : ''}
                onClick={() => setSpendTab(id)}
              >
                {label}
              </button>
            ))}
          </div>
          {spendTab === 'budget' && expenses.length > 0 && (
            <button
              type="button"
              className="dashboard-icon-btn"
              onClick={() => setBudgetView((v) => (v === 'list' ? 'chart' : 'list'))}
              aria-label={budgetView === 'list' ? 'Show as chart' : 'Show as list'}
              title={budgetView === 'list' ? 'Show as chart' : 'Show as list'}
            >
              {budgetView === 'list' ? <BarChart3 size={16} /> : <List size={16} />}
            </button>
          )}
        </div>

        <div key={spendTab} className="dashboard-tab-panel">
        {spendTab !== 'budget' ? (
          <SpendingInsightsCard
            insights={spendingInsights}
            loading={historyLoading && !profileExpenses.length}
            embedded
            tab={spendTab}
          />
        ) : (
        <>

        {!loading && expenses.length === 0 && (
          <p className="dashboard-note">
            No expenses this month yet. Synced a sheet? Imported rows show in the month they&rsquo;re dated — use the month picker.
          </p>
        )}

        {!loading && otherSpend > 0 && (
          <p className="dashboard-note dashboard-note--warn">
            UGX {fmt(otherSpend)} is in {offBudget.categories.length === 1 ? 'a category' : 'categories'} not in your budget
            {offBudget.categories.length > 0 && (
              <> ({offBudget.categories.slice(0, 3).join(', ')}{offBudget.categories.length > 3 && ` +${offBudget.categories.length - 3}`})</>
            )}
            .{' '}
            <Link to="/settings#budget" className="inline-link">Add to budget</Link>
            {offBudget.sheet > 0 && ' or rename the category column in your sheet'}.
          </p>
        )}

        {loading ? (
          <Spinner />
        ) : budgetView === 'chart' && expenses.length > 0 ? (
          <>
            <p className="chart-caption">
              <span className="chart-swatch" style={{ background: BUDGET_BAR }} /> Budget
              <span className="chart-swatch chart-swatch-actual" /> Actual
            </p>
            <div className="chart-wrap" style={isNarrow ? { height: Math.max(260, chartData.length * 44) } : undefined}>
              <ResponsiveContainer width="100%" height="100%">
                {isNarrow ? (
                  <BarChart data={chartData} layout="vertical" barCategoryGap="22%" margin={{ left: 0, right: 8 }}>
                    <XAxis type="number" tick={{ fill: 'var(--muted)', fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                    <YAxis type="category" dataKey="name" width={92} tick={{ fill: 'var(--muted)', fontSize: 11 }} axisLine={false} tickLine={false} />
                    <Tooltip content={<CustomTooltip />} />
                    <Bar dataKey="Budget" fill={BUDGET_BAR} radius={[0, 4, 4, 0]} />
                    <Bar dataKey="Actual" fill="var(--accent)" radius={[0, 4, 4, 0]}>
                      {chartData.map((entry, i) => (
                        <Cell key={i} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                ) : (
                  <BarChart data={chartData} barCategoryGap="22%">
                    <XAxis dataKey="name" interval={0} tick={{ fill: 'var(--muted)', fontSize: 11 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: 'var(--muted)', fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                    <Tooltip content={<CustomTooltip />} />
                    <Bar dataKey="Budget" fill={BUDGET_BAR} radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Actual" fill="var(--accent)" radius={[4, 4, 0, 0]}>
                      {chartData.map((entry, i) => (
                        <Cell key={i} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          </>
        ) : (
          <div className="dashboard-budget-list">
            {visibleCategories.map((cat) => {
              const unbudgeted = cat.type === 'unbudgeted'
              const over = !unbudgeted && cat.actual > cat.amount
              return (
                <Link
                  key={cat.category}
                  className="breakdown-row"
                  to={unbudgeted ? `/expenses?month=${month}` : `/expenses?category=${encodeURIComponent(cat.category)}&month=${month}`}
                  title={`See ${cat.category} expenses`}
                >
                  <span className="breakdown-row-emoji" style={{ '--cat': cat.color }} aria-hidden>
                    {categoryEmoji(cat.category, cat)}
                  </span>
                  <span className="breakdown-row-label">
                    {cat.category}
                    {unbudgeted && <Badge color="var(--amber)">not budgeted</Badge>}
                  </span>
                  <span className="breakdown-row-bar">
                    <ProgressBar
                      value={unbudgeted ? 1 : cat.actual}
                      max={unbudgeted ? 1 : cat.amount}
                      color={unbudgeted ? 'var(--amber)' : over ? 'var(--red)' : cat.color}
                    />
                  </span>
                  <span className="breakdown-row-pct" style={{ color: over ? 'var(--red)' : 'var(--muted)' }}>
                    {unbudgeted ? '' : `${cat.pct}%`}
                  </span>
                  <span className="breakdown-row-amount">
                    <strong style={{ color: over ? 'var(--red)' : 'var(--text)' }}>{money(cat.actual)}</strong>
                    {!unbudgeted && <small>of {money(cat.amount)}</small>}
                  </span>
                  {cat.fromInvestments > 0 && (
                    <span className="breakdown-row-note">Includes UGX {fmt(cat.fromInvestments)} added on the Investments page</span>
                  )}
                </Link>
              )
            })}
            {hiddenCount > 0 && (
              <button type="button" className="dashboard-show-more" onClick={() => setShowAllCategories((v) => !v)}>
                {showAllCategories ? 'Show less' : `Show all ${sortedCategories.length} categories`}
              </button>
            )}
          </div>
        )}
        </>
        )}
        </div>
      </Card>
      </section>

      {/* 4 · Goals & habits. */}
      <section className="dashboard-group">
        <div className="dashboard-heading">
          <h2>Goals &amp; habits</h2>
          <Link to="/goals" className="inline-link">All goals</Link>
        </div>
        {topGoal && <TopGoalCard goal={topGoal.goal} progress={topGoal.progress} money={money} />}

      {trackers.length > 0 && (
        <Card className="dashboard-section">
          <div className="dashboard-budget-head">
            <SectionTitle>Personal trackers</SectionTitle>
            <Link to="/trackers" className="inline-link">
              View all
            </Link>
          </div>
          {trackersLoading ? (
            <Spinner />
          ) : (
            <div className="dashboard-tracker-grid">
              {trackerSummaries.map(({ tracker, stats }) => {
                const Icon = getTrackerIcon(tracker.icon)
                const unitPlural = stats.unitLabel.endsWith('s') ? stats.unitLabel : `${stats.unitLabel}s`
                return (
                  <Link key={tracker.id} to={`/trackers/${tracker.id}`} className="dashboard-tracker-card">
                    <div className="dashboard-tracker-head">
                      <div className="dashboard-tracker-icon" aria-hidden>
                        <Icon size={18} />
                      </div>
                      <div>
                        <div className="dashboard-tracker-title">{tracker.label}</div>
                        <div className="dashboard-tracker-meta">
                          {stats.isCurrentMonth && stats.weekCount != null
                            ? `${stats.weekCount}/${stats.targetPerWeek} this week`
                            : `${stats.count} ${unitPlural} this month`}
                        </div>
                      </div>
                    </div>
                    {stats.isCurrentMonth && stats.weekCount != null && (
                      <div className="dashboard-tracker-progress">
                        <div className="dashboard-tracker-progress-label">
                          <span>This week</span>
                          <span>{stats.weekCount} / {stats.targetPerWeek}</span>
                        </div>
                        <ProgressBar value={stats.weekCount} max={stats.targetPerWeek} color="var(--teal)" height={6} />
                      </div>
                    )}
                    <div className="dashboard-tracker-progress">
                      <div className="dashboard-tracker-progress-label">
                        <span>This month</span>
                        <span>
                          {stats.count}
                          {stats.maxUnits != null ? ` / ${stats.maxUnits}` : ` / ${stats.monthTarget}`}
                        </span>
                      </div>
                      <ProgressBar
                        value={stats.count}
                        max={stats.maxUnits ?? stats.monthTarget}
                        color="var(--accent)"
                        height={6}
                      />
                    </div>
                    {stats.unspent > 0 && (
                      <div className="dashboard-tracker-unspent">
                        UGX {fmt(stats.unspent)} left in this budget
                      </div>
                    )}
                  </Link>
                )
              })}
            </div>
          )}
        </Card>
      )}
        <SpendingProfileGame profile={spendingProfile} game={spendingGame} compact />
      </section>
    </div>
  )
}
