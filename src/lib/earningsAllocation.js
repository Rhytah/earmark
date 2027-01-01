import { incomeSummary, sumLoggedIncome } from './income'
import { isSavingsCategory, movesInMonth, splitMoney, withSetAside } from './setAside'

const ENVELOPE = { needs: 0.5, wants: 0.3, savings: 0.2 }

function bucketForType(type) {
  if (type === 'fixed') return 'needs'
  if (type === 'variable') return 'wants'
  return 'savings'
}

function bucketLabel(bucket) {
  if (bucket === 'needs') return 'Needs (fixed)'
  if (bucket === 'wants') return 'Wants (variable)'
  return 'Savings'
}

function filterByMonth(items, monthKey, dateField = 'date') {
  return (items || []).filter((row) => String(row[dateField]).slice(0, 7) === monthKey)
}

export function buildEarningsAllocationReport({
  settings,
  expenses = [],
  incomeEntries = [],
  moves = [],
  focusMonth,
}) {
  const budget = settings?.budget || []
  const budgetNames = new Set(budget.map((b) => b.category))

  const monthExpenses = filterByMonth(expenses, focusMonth)
  const monthIncomeRows = filterByMonth(incomeEntries, focusMonth)
  const monthMoves = movesInMonth(moves, focusMonth)

  const loggedIncome = sumLoggedIncome(monthIncomeRows)
  const expected = incomeSummary(settings)
  // Only logged income is money to spend. Targets and forecasts can still plan on what's expected.
  const income = loggedIncome
  const planIncome = loggedIncome > 0 ? loggedIncome : expected.total
  const incomeSource = loggedIncome > 0 ? 'logged' : expected.total > 0 ? 'expected' : 'none'

  const logged = {}
  for (const e of monthExpenses) {
    logged[e.category] = (logged[e.category] || 0) + Number(e.amount || 0)
  }
  // Savings lines show what was set aside in them, whether or not it was logged as an expense.
  const byCategory = withSetAside(logged, monthMoves)

  const lines = new Set(monthMoves.map((m) => m.line))
  const isSavings = (cat) => isSavingsCategory(cat, settings) || (lines.has(cat) && !budgetNames.has(cat))
  let unmappedSpend = 0
  for (const [cat, amount] of Object.entries(byCategory)) {
    if (!budgetNames.has(cat) && !isSavings(cat)) unmappedSpend += amount
  }

  const spendingByType = budget.reduce(
    (acc, line) => {
      const bucket = bucketForType(line.type)
      acc[bucket] += byCategory[line.category] || 0
      return acc
    },
    { needs: 0, wants: 0, savings: 0 },
  )
  const { spent: totalSpent, setAside, used: totalAllocated } = splitMoney({ expenses: monthExpenses, moves: monthMoves, settings })
  // Everything set aside, wherever it went; taking out more than went in counts as none.
  spendingByType.savings = Math.max(0, setAside)
  spendingByType.wants += unmappedSpend
  const remaining = income - totalAllocated
  const allocationPct = income > 0 ? Math.round((totalAllocated / income) * 100) : 0

  const envelopeTargets = {
    needs: Math.round(planIncome * ENVELOPE.needs),
    wants: Math.round(planIncome * ENVELOPE.wants),
    savings: Math.round(planIncome * ENVELOPE.savings),
  }

  const buckets = (['needs', 'wants', 'savings']).map((key) => {
    const actual = spendingByType[key]
    const target = envelopeTargets[key]
    const diff = actual - target
    const actualPct = planIncome > 0 ? Math.round((actual / planIncome) * 100) : 0
    const targetPct = Math.round(ENVELOPE[key] * 100)
    let status = 'on'
    if (diff > Math.max(15000, planIncome * 0.03)) status = 'over'
    else if (diff < -Math.max(15000, planIncome * 0.03)) status = 'under'
    return {
      key,
      label: bucketLabel(key),
      targetPct,
      targetAmount: target,
      actualAmount: actual,
      actualPct,
      diff,
      status,
    }
  })

  const categoryRows = budget
    .map((line) => {
      const actual = byCategory[line.category] || 0
      const budgetAmount = Number(line.amount) || 0
      const variance = budgetAmount - actual
      const pctOfIncome = planIncome > 0 ? Math.round((actual / planIncome) * 100) : 0
      const pctOfSpend = totalSpent > 0 ? Math.round((actual / totalSpent) * 100) : 0
      let status = 'none'
      if (actual > 0 || budgetAmount > 0) {
        if (budgetAmount <= 0) status = actual > 0 ? 'unbudgeted' : 'none'
        else if (actual > budgetAmount * 1.1) status = 'over'
        else if (actual < budgetAmount * 0.85) status = 'under'
        else status = 'on'
      }
      return {
        category: line.category,
        type: line.type,
        bucket: bucketForType(line.type),
        color: line.color,
        budgetAmount,
        actual,
        variance,
        pctOfIncome,
        pctOfSpend,
        status,
      }
    })
    .filter((row) => row.actual > 0 || row.budgetAmount > 0)
    .sort((a, b) => b.actual - a.actual)

  const unmappedRows = Object.entries(byCategory)
    .filter(([cat]) => !budgetNames.has(cat))
    .map(([category, actual]) => ({
      category,
      type: isSavings(category) ? 'savings' : 'variable',
      bucket: isSavings(category) ? 'savings' : 'wants',
      color: 'var(--muted)',
      budgetAmount: 0,
      actual,
      variance: -actual,
      pctOfIncome: planIncome > 0 ? Math.round((actual / planIncome) * 100) : 0,
      pctOfSpend: totalSpent > 0 ? Math.round((actual / totalSpent) * 100) : 0,
      status: 'unmapped',
    }))
    .sort((a, b) => b.actual - a.actual)

  const incomeBySource = {}
  for (const row of monthIncomeRows) {
    incomeBySource[row.source] = (incomeBySource[row.source] || 0) + Number(row.amount || 0)
  }

  const insights = buildInsights({
    focusMonth,
    income,
    incomeSource,
    loggedIncome,
    expectedTotal: expected.total,
    incomeBySource,
    monthIncomeRows,
    totalSpent,
    totalAllocated,
    remaining,
    allocationPct,
    buckets,
    categoryRows,
    unmappedRows,
    unmappedSpend,
    setAside,
    monthExpenses,
  })

  return {
    focusMonth,
    income,
    planIncome,
    incomeSource,
    loggedIncome,
    expectedIncome: expected.total,
    incomeBySource: Object.entries(incomeBySource).map(([source, amount]) => ({ source, amount })),
    totalSpent,
    setAside,
    totalAllocated,
    remaining,
    allocationPct,
    buckets,
    categoryRows,
    unmappedRows,
    envelopeTargets,
    insights,
    forecastGuide: buildForecastGuide({
      income,
      incomeSource,
      buckets,
      categoryRows,
      unmappedRows,
      remaining,
    }),
    hasData: monthExpenses.length > 0 || monthIncomeRows.length > 0,
  }
}

function buildForecastGuide({ incomeSource, buckets, categoryRows, unmappedRows, remaining }) {
  const allRows = [...categoryRows, ...unmappedRows]

  return buckets.map((bucket) => {
    const categories = allRows
      .filter((row) => row.bucket === bucket.key && row.actual > 0)
      .sort((a, b) => b.actual - a.actual)

    const forecastMonthly = bucket.actualAmount
    const forecast3Mo = Math.round(bucket.actualAmount * 3)
    const target3Mo = Math.round(bucket.targetAmount * 3)

    let statusLabel = 'On target'
    if (bucket.status === 'over') statusLabel = 'Above target'
    else if (bucket.status === 'under') statusLabel = 'Below target'

    let tip = null
    if (bucket.status === 'over') {
      const top = categories[0]
      tip = top
        ? `Trim ${top.category} or similar wants/needs — UGX ${fmtNum(bucket.diff)} above the ${bucket.targetPct}% guide.`
        : `Spending UGX ${fmtNum(bucket.diff)} above the ${bucket.targetPct}% guide this month.`
    } else if (bucket.status === 'under' && bucket.actualAmount === 0) {
      tip = `Nothing logged in ${bucket.label.toLowerCase()} yet — room to allocate up to UGX ${fmtNum(bucket.targetAmount)}.`
    } else if (bucket.status === 'under' && remaining > 0) {
      tip = `UGX ${fmtNum(Math.abs(bucket.diff))} below guide — could redirect to savings or other buckets.`
    } else if (bucket.status === 'on') {
      tip = `Well balanced at ${bucket.actualPct}% of income.`
    }

    return {
      ...bucket,
      statusLabel,
      forecastMonthly,
      forecast3Mo,
      target3Mo,
      categories: categories.map((row) => ({
        category: row.category,
        color: row.color,
        actual: row.actual,
        budgetAmount: row.budgetAmount,
        pctOfIncome: row.pctOfIncome,
        pctOfBucket: bucket.actualAmount > 0 ? Math.round((row.actual / bucket.actualAmount) * 100) : 0,
        shareLabel: bucket.actualAmount > 0 ? `${Math.round((row.actual / bucket.actualAmount) * 100)}% of bucket` : '',
        status: row.status,
      })),
      tip,
      incomeBasis: incomeSource,
    }
  })
}

function buildInsights(ctx) {
  const lines = []
  const monthName = formatMonthLabel(ctx.focusMonth)

  if (ctx.incomeSource === 'logged') {
    lines.push(`You logged UGX ${fmtNum(ctx.loggedIncome)} in income for ${monthName}.`)
    if (ctx.incomeBySource.length > 1) {
      const top = [...ctx.incomeBySource].sort((a, b) => b.amount - a.amount)[0]
      lines.push(`Largest inflow: ${top.source} (UGX ${fmtNum(top.amount)}).`)
    }
  } else if (ctx.expectedTotal > 0) {
    lines.push(
      `No income logged for ${monthName}, so nothing counts as money to spend yet. Targets use the UGX ${fmtNum(ctx.expectedTotal)} you expect.`,
    )
  } else {
    lines.push(`Set salary or log income to compare earnings vs spending for ${monthName}.`)
  }

  if (!ctx.monthExpenses.length) {
    lines.push(`No expenses logged for ${monthName} yet.`)
    return lines
  }

  if (!(ctx.income > 0)) {
    lines.push(`UGX ${fmtNum(ctx.totalAllocated)} spent and saved with no income logged to cover it.`)
  } else if (ctx.remaining >= 0) {
    lines.push(
      `UGX ${fmtNum(ctx.remaining)} unallocated (${100 - ctx.allocationPct}% of income) after spending and savings.`,
    )
  } else {
    lines.push(
      `Over-allocated by UGX ${fmtNum(Math.abs(ctx.remaining))} — spending and savings exceed income this month.`,
    )
  }

  for (const bucket of ctx.buckets) {
    if (bucket.status === 'over') {
      lines.push(
        `${bucket.label} used ${bucket.actualPct}% of income (target ${bucket.targetPct}%) — UGX ${fmtNum(bucket.diff)} above guide.`,
      )
    } else if (bucket.status === 'under' && bucket.actualAmount > 0) {
      lines.push(
        `${bucket.label} at ${bucket.actualPct}% of income — UGX ${fmtNum(Math.abs(bucket.diff))} below the ${bucket.targetPct}% guide.`,
      )
    }
  }

  const overBudget = ctx.categoryRows.filter((r) => r.status === 'over')
  if (overBudget.length) {
    lines.push(
      `${overBudget.length} categor${overBudget.length === 1 ? 'y' : 'ies'} over budget: ${overBudget.slice(0, 3).map((r) => r.category).join(', ')}${overBudget.length > 3 ? '…' : ''}.`,
    )
  }

  const top = [...ctx.categoryRows, ...ctx.unmappedRows].filter((r) => r.bucket !== 'savings').sort((a, b) => b.actual - a.actual)[0]
  if (top && top.actual > 0) {
    lines.push(`${top.category} is your biggest outflow at ${top.pctOfIncome}% of income (UGX ${fmtNum(top.actual)}).`)
  }

  if (ctx.unmappedSpend > 0) {
    lines.push(
      `UGX ${fmtNum(ctx.unmappedSpend)} spent in categories not in your budget — rename or add budget lines in Settings.`,
    )
  }

  if (ctx.setAside > 0) {
    lines.push(`UGX ${fmtNum(ctx.setAside)} saved this month.`)
  }

  const underWithRoom = ctx.categoryRows.filter((r) => r.status === 'under' && r.variance > 50000)
  if (underWithRoom.length === 1) {
    lines.push(`${underWithRoom[0].category} is well under budget — UGX ${fmtNum(underWithRoom[0].variance)} headroom.`)
  }

  return lines.slice(0, 8)
}

function fmtNum(n) {
  return new Intl.NumberFormat('en-UG', { maximumFractionDigits: 0 }).format(Math.round(n))
}

function formatMonthLabel(monthKey) {
  const [year, month] = monthKey.split('-').map(Number)
  return new Date(year, month - 1, 1).toLocaleDateString('en-UG', { month: 'long', year: 'numeric' })
}

export { ENVELOPE, bucketForType, bucketLabel }
