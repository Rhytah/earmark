import { format, parseISO } from 'date-fns'

export const TX_TYPES = [
  { id: 'deposit', label: 'Contribution / deposit', direction: 'in' },
  { id: 'dividend', label: 'Interest / dividend', direction: 'in' },
  { id: 'sell', label: 'Sale', direction: 'in' },
  { id: 'buy', label: 'Purchase', direction: 'out' },
  { id: 'withdrawal', label: 'Withdrawal', direction: 'out' },
  { id: 'fee', label: 'Fee / tax', direction: 'out' },
]

export const TX_LABELS = Object.fromEntries(TX_TYPES.map((t) => [t.id, t.label]))

export const TX_COLORS = {
  deposit: 'var(--green)',
  dividend: 'var(--teal)',
  sell: 'var(--accent)',
  buy: 'var(--amber)',
  withdrawal: 'var(--amber)',
  fee: 'var(--red)',
}

const INFLOW = new Set(['deposit', 'dividend', 'sell'])

export function identifyInvestmentProvider(asset) {
  const text = String(asset || '').toLowerCase()
  if (text.includes('sanlam')) return 'Sanlam'
  if (text.includes('prudential') || text.includes('pru')) return 'Prudential'
  const compact = String(asset || '').trim()
  if (!compact) return 'Other'
  return compact.split(/\s+/).slice(0, 2).join(' ')
}

export function txDirection(txType) {
  return INFLOW.has(txType) ? 'in' : 'out'
}

export function txDisplayAmount(tx) {
  const amount = Math.abs(Number(tx.amount || 0))
  return txDirection(tx.tx_type) === 'in' ? amount : -amount
}

export function latestClosingBalance(transactions) {
  const withBalance = (transactions || [])
    .filter((t) => t.balance_amount != null)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
  return withBalance[0]?.balance_amount ?? null
}

export function monthInvestmentsView(transactions = []) {
  const totals = { deposit: 0, dividend: 0, sell: 0, buy: 0, withdrawal: 0, fee: 0 }
  let statementDeposit = 0
  let statementInterest = 0
  let statementWithdrawal = 0
  let statementTax = 0

  const byProvider = {}
  const groupedByDate = {}

  for (const t of transactions) {
    totals[t.tx_type] = (totals[t.tx_type] || 0) + Math.abs(Number(t.amount || 0))
    statementDeposit += Number(t.deposit_amount || 0)
    statementInterest += Number(t.interest_amount || 0)
    statementWithdrawal += Number(t.withdrawal_amount || 0)
    statementTax += Number(t.withholding_tax_amount || 0)

    const provider = identifyInvestmentProvider(t.asset)
    if (!byProvider[provider]) {
      byProvider[provider] = { provider, inflow: 0, outflow: 0, count: 0, latestBalance: null }
    }
    const bucket = byProvider[provider]
    bucket.count += 1
    const signed = txDisplayAmount(t)
    if (signed >= 0) bucket.inflow += signed
    else bucket.outflow += Math.abs(signed)
    if (t.balance_amount != null) {
      if (!bucket.latestBalance || String(t.date) >= String(bucket.latestBalanceDate || '')) {
        bucket.latestBalance = Number(t.balance_amount)
        bucket.latestBalanceDate = t.date
      }
    }

    const dateKey = String(t.date)
    if (!groupedByDate[dateKey]) groupedByDate[dateKey] = []
    groupedByDate[dateKey].push(t)
  }

  const moneyIn =
    (statementDeposit || totals.deposit) +
    (statementInterest || totals.dividend) +
    totals.sell
  const moneyOut =
    totals.buy +
    (statementWithdrawal || totals.withdrawal) +
    (statementTax || totals.fee)
  const netFlow = moneyIn - moneyOut
  const contributions = statementDeposit || totals.deposit
  const returns = (statementInterest || totals.dividend) + totals.sell
  const outflows = moneyOut
  const closingBalance = latestClosingBalance(transactions)

  const providers = Object.values(byProvider).sort((a, b) => b.inflow + b.outflow - (a.inflow + a.outflow))

  return {
    totals,
    statementDeposit,
    statementInterest,
    statementWithdrawal,
    statementTax,
    moneyIn,
    moneyOut,
    contributions,
    returns,
    outflows,
    netFlow,
    closingBalance,
    providers,
    groupedByDate,
    count: transactions.length,
  }
}

export function formatActivityDate(dateStr) {
  try {
    return format(parseISO(dateStr), 'EEEE, MMM d')
  } catch {
    return dateStr
  }
}

export function providerFilterOptions(transactions) {
  const map = new Map()
  for (const t of transactions) {
    const label = identifyInvestmentProvider(t.asset)
    map.set(label.toLowerCase(), label)
  }
  return [['all', 'All'], ...Array.from(map.entries()).map(([id, label]) => [id, label])]
}

/** Plain-language kinds for the add form, from your wallet's point of view. */
export const TX_KIND_HINTS = {
  deposit: 'Money you paid into a fund or policy',
  buy: 'Shares, bonds or units you bought',
  dividend: 'Interest, dividends or bonuses you earned',
  sell: 'Shares or units you sold',
  withdrawal: 'Money you took back out',
  fee: 'Charges or tax taken off',
}

const num = (v) => (v == null || v === '' ? null : Number(v))

/**
 * How one row moves money, seen from your pocket:
 * putIn (you paid in), earned (interest/dividends), takenOut (came back to you), fees.
 * Statement rows carry a deposit/interest/withdrawal/tax breakdown; when present it wins.
 */
export function txFlows(tx) {
  const split = [tx.deposit_amount, tx.interest_amount, tx.withdrawal_amount, tx.withholding_tax_amount].map(num)
  if (split.some((v) => v != null && Number.isFinite(v))) {
    const [d, i, w, f] = split.map((v) => Math.abs(v || 0))
    return { putIn: d, earned: i, takenOut: w, fees: f }
  }
  const amount = Math.abs(Number(tx.amount || 0))
  const flows = { putIn: 0, earned: 0, takenOut: 0, fees: 0 }
  if (tx.tx_type === 'deposit' || tx.tx_type === 'buy') flows.putIn = amount
  else if (tx.tx_type === 'dividend') flows.earned = amount
  else if (tx.tx_type === 'withdrawal' || tx.tx_type === 'sell') flows.takenOut = amount
  else if (tx.tx_type === 'fee') flows.fees = amount
  return flows
}

function sumFlows(rows) {
  const t = { putIn: 0, earned: 0, takenOut: 0, fees: 0 }
  for (const r of rows) {
    const f = txFlows(r)
    t.putIn += f.putIn
    t.earned += f.earned
    t.takenOut += f.takenOut
    t.fees += f.fees
  }
  return t
}

/**
 * All-time picture per investment: what it is worth, what you put in, and the growth.
 * Worth uses the latest statement balance when there is one, otherwise an estimate
 * from what you logged (put in + earned − taken out − fees).
 */
export function portfolioView(transactions = []) {
  const groups = new Map()
  for (const t of transactions) {
    const name = identifyInvestmentProvider(t.asset)
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name).push(t)
  }

  const holdings = [...groups.entries()].map(([name, rows]) => {
    const flows = sumFlows(rows)
    const sorted = [...rows].sort((a, b) => String(b.date).localeCompare(String(a.date)))
    const withBalance = sorted.find((r) => r.balance_amount != null && Number.isFinite(Number(r.balance_amount)))
    const estimated = flows.putIn + flows.earned - flows.takenOut - flows.fees
    const value = withBalance ? Number(withBalance.balance_amount) : Math.max(0, estimated)
    const netPutIn = flows.putIn - flows.takenOut
    const growth = value - netPutIn
    return {
      name,
      ...flows,
      netPutIn,
      value,
      growth,
      growthPct: netPutIn > 0 ? (growth / netPutIn) * 100 : null,
      fromStatement: !!withBalance,
      asOf: withBalance ? withBalance.date : sorted[0]?.date ?? null,
      lastActivity: sorted[0]?.date ?? null,
      count: rows.length,
    }
  })
  holdings.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name))

  const total = holdings.reduce(
    (s, h) => ({
      value: s.value + h.value,
      netPutIn: s.netPutIn + h.netPutIn,
      earned: s.earned + h.earned,
      fees: s.fees + h.fees,
    }),
    { value: 0, netPutIn: 0, earned: 0, fees: 0 },
  )
  total.growth = total.value - total.netPutIn
  total.growthPct = total.netPutIn > 0 ? (total.growth / total.netPutIn) * 100 : null
  total.allFromStatements = holdings.length > 0 && holdings.every((h) => h.fromStatement)

  return { holdings, total }
}

/**
 * Signed from the investment's side, matching the Investments page:
 * money paid in (deposits, purchases) or earned is +, withdrawals, sales and fees are −.
 */
export function investmentDelta(tx) {
  const f = txFlows(tx)
  return f.putIn + f.earned - f.takenOut - f.fees
}

/** One month's flows in plain words for the activity summary. */
export function monthFlows(transactions = []) {
  return sumFlows(transactions)
}
