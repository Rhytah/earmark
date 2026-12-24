import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts'
import { Camera, ChevronRight, PieChart, Plus, Wallet, X } from 'lucide-react'
import { useAppSettings } from '../context/useAppSettings'
import { useAuth } from '../context/useAuth'
import { useSpace } from '../context/useSpace'
import { firstNameOf } from '../lib/userDisplay'
import { useCountUp } from '../lib/useCountUp'
import { celebrateOnce } from '../lib/celebrate'
import { categoryEmoji } from '../lib/categoryEmoji'
import { pickDashboardWin } from '../lib/dashboardWins'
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

function UsageRing({ pct }) {
  const clamped = Math.max(0, Math.min(100, pct))
  const r = 42
  const c = 2 * Math.PI * r
  const color = pct > 100 ? 'var(--red)' : pct > 85 ? 'var(--amber)' : 'var(--green)'
  return (
    <div className="usage-ring" role="img" aria-label={`${Math.round(pct)}% of income used`}>
      <svg viewBox="0 0 100 100" width="104" height="104">
        <circle cx="50" cy="50" r={r} className="usage-ring-track" />
        <circle
          cx="50"
          cy="50"
          r={r}
          className="usage-ring-fill"
          stroke={color}
          strokeDasharray={c}
          strokeDashoffset={c * (1 - clamped / 100)}
        />
      </svg>
      <div className="usage-ring-label">
        <strong>{Math.round(pct)}%</strong>
        <span>used</span>
      </div>
    </div>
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
  return (
    <div className={`dashboard-win dashboard-win--${win.id}`} role="status">
      <span className="dashboard-win-emoji" aria-hidden>{win.emoji}</span>
      <div className="dashboard-win-body">
        <strong>{win.title}</strong>
        <span>{win.text}</span>
      </div>
      <button type="button" className="dashboard-win-close" onClick={onDismiss} aria-label="Dismiss">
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
    <div className="page">
      <header className="page-header">
        <div>
          <h1 className="page-title">
            {greetingFor()}
            {firstName ? `, ${firstName}` : ''} <span className="wave" aria-hidden>👋</span>
          </h1>
          <p className="page-subtitle">
            {mood.emoji} {mood.text}
          </p>
        </div>
        <div className="page-header-actions">
          <MonthPicker value={month} onChange={setMonth} />
        </div>
      </header>

      <Card className="dashboard-hero">
        <div className="dashboard-hero-top">
          <div className="dashboard-hero-main">
            <div className="dashboard-hero-label">{remaining < 0 ? 'Over your income by' : 'Left to spend'}</div>
            <div
              className="dashboard-hero-amount"
              style={{ color: remaining < 0 ? 'var(--red)' : 'var(--green)' }}
            >
              UGX {fmt(Math.abs(animatedRemaining))}
            </div>
            <div className="dashboard-hero-meta">
              UGX {fmt(incomeUsed)} used of UGX {fmt(monthlyIncome)} income
            </div>
          </div>
          <UsageRing pct={usedPct} />
        </div>
        <div className="dashboard-hero-stats">
          <Link to="/income" className="dashboard-hero-stat">
            <span>Income</span>
            <strong>UGX {money(income.hasLogged ? income.logged : income.total)}</strong>
            <small>{income.hasLogged ? 'logged' : 'expected'}</small>
          </Link>
          <Link to="/expenses" className="dashboard-hero-stat">
            <span>Spent</span>
            <strong style={{ color: totalSpend > monthlyIncome * 0.8 ? 'var(--red)' : undefined }}>
              UGX {money(totalSpend)}
            </strong>
            <small>{expenses.length} expense{expenses.length === 1 ? '' : 's'}</small>
          </Link>
          {!activeSpaceId && (
            <Link to="/investments" className="dashboard-hero-stat">
              <span>Invested</span>
              <strong style={{ color: 'var(--accent)' }}>UGX {money(investedThisMonth)}</strong>
              <small>this month</small>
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

      {/* Things to act on — each hides itself when there is nothing to do. */}
      <TrackReminderBanner />
      {activeSpace && <SettleUpCard profile={activeSpace} compact />}
      <UpcomingBillsCard />
      {month === getCurrentMonth() && new Date().getDate() <= 7 && (
        <MonthReviewCard month={previousMonth(month)} compact />
      )}

      <Card className="dashboard-section">
        <div className="dashboard-budget-head">
          <SectionTitle>Budget</SectionTitle>
          {expenses.length > 0 && (
            <div className="dashboard-budget-toggle" role="tablist" aria-label="Budget view">
              {[['list', 'List'], ['chart', 'Chart']].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={budgetView === id}
                  className={budgetView === id ? 'active' : ''}
                  onClick={() => setBudgetView(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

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
                  <div className="breakdown-row-head">
                    <div className="breakdown-row-name">
                      <span className="breakdown-row-emoji" style={{ '--cat': cat.color }} aria-hidden>
                        {categoryEmoji(cat.category, cat)}
                      </span>
                      <span className="breakdown-row-label">{cat.category}</span>
                      {unbudgeted && <Badge color="var(--amber)">not budgeted</Badge>}
                    </div>
                    <div className="breakdown-row-amount">
                      <strong style={{ color: over ? 'var(--red)' : 'var(--text)' }}>{fmt(cat.actual)}</strong>
                      {!unbudgeted && <span> / {fmt(cat.amount)}</span>}
                      {!unbudgeted && (
                        <span className="breakdown-row-pct" style={{ color: over ? 'var(--red)' : 'var(--muted)' }}>
                          {cat.pct}%
                        </span>
                      )}
                    </div>
                  </div>
                  <ProgressBar
                    value={unbudgeted ? 1 : cat.actual}
                    max={unbudgeted ? 1 : cat.amount}
                    color={unbudgeted ? 'var(--amber)' : over ? 'var(--red)' : cat.color}
                  />
                  {cat.fromInvestments > 0 && (
                    <div className="breakdown-row-note">Includes UGX {fmt(cat.fromInvestments)} added on the Investments page</div>
                  )}
                  <ChevronRight size={14} className="breakdown-row-chevron" aria-hidden />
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
      </Card>

      <SpendingInsightsCard insights={spendingInsights} loading={historyLoading && !profileExpenses.length} showWhere={false} />

      <SpendingProfileGame profile={spendingProfile} game={spendingGame} compact />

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
                        UGX {fmt(stats.unspent)} unspent
                      </div>
                    )}
                  </Link>
                )
              })}
            </div>
          )}
        </Card>
      )}
    </div>
  )
}
