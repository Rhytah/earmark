/**
 * Where does a money entry belong? People log an investment as an expense, salary as
 * spending, or a bill payment twice. These pure checks look at the words (and, for SMS,
 * which way the money moved) and suggest the right place. Nothing is moved without the
 * user tapping the suggestion.
 */

// Investment houses and savings products common in Uganda. `insurer` ones only count
// with life/savings wording, because their motor or medical premiums are spending.
const PROVIDERS = [
  { name: 'Sanlam', re: /\bsanlam\b/i },
  { name: 'Old Mutual', re: /\b(?:uap\s*)?old\s*mutual\b/i },
  { name: 'ICEA Lion', re: /\bicea\b/i },
  { name: 'XENO', re: /\bxeno\b/i },
  { name: 'NSSF', re: /\bnssf\b/i },
  { name: 'Octis', re: /\boctis\b/i },
  { name: 'Stanbic Unit Trust', re: /\b(?:sbg|stanbic)\s*(?:unit\s*trust|money\s*market|asset|investment)/i },
  { name: 'Absa Unit Trust', re: /\babsa\s*(?:unit\s*trust|money\s*market)/i },
  { name: 'CIC', re: /\bcic\s*(?:africa|asset|fund|unit|money\s*market)/i },
  { name: 'Treasury', re: /\b(?:treasury\s*(?:bills?|bonds?)|t-?bills?|gov(?:ernmen)?t\s*bonds?)\b/i },
  { name: 'Fixed deposit', re: /\bfixed\s*deposit\b/i },
  { name: 'SACCO', re: /\bsacco\b/i },
  { name: 'Prudential', re: /\bprudential\b/i, insurer: true },
  { name: 'Britam', re: /\bbritam\b/i, insurer: true },
  { name: 'Jubilee', re: /\bjubilee\b/i, insurer: true },
  { name: 'Liberty Life', re: /\bliberty\b/i, insurer: true },
  { name: 'GA Insurance', re: /\bga\s*insurance\b/i, insurer: true },
]

const SAVINGS_WORDS = /\b(?:life|endowment|education\s*plan|savings?\s*plan|investment|invest(?:ed|ing)?|policy|unit\s*trust|money\s*market|annuity|pension|retirement)\b/i
const NOT_SAVINGS = /\b(?:motor|car|vehicle|medical|health|hospital|travel|fire|property|third\s*party|comprehensive)\b/i
const GENERIC_INVESTMENT =
  /\b(?:unit\s*trust|money\s*market|invest(?:ment|ed|ing)?|savings\s*plan|endowment|education\s*plan|shares?|stocks?|bonds?|dividends?|portfolio)\b/i

const INCOME_WORDS = /\b(?:salary|wages?|payroll|got paid|paid me|received from|payment from|refund(?:ed)?|allowance|stipend|commission earned|bonus from)\b/i
const OWN_TRANSFER_WORDS =
  /\b(?:to my (?:bank|account|savings|wallet|momo)|own account|my other account|momo to bank|bank to (?:momo|wallet|mobile money)|wallet to bank|between my accounts|moved? (?:money )?to savings)\b/i

function txTypeFrom(text, direction) {
  if (/\b(?:dividend|interest|bonus|profit share)\b/i.test(text)) return 'dividend'
  if (/\b(?:withdraw(?:al|n)?|redeem(?:ed)?|redemption|pay-?out|matur(?:ity|ed))\b/i.test(text)) return 'withdrawal'
  // No fee detection: mobile money messages always mention their own fee.
  if (/\b(?:bought|buy|purchase[ds]?)\b.{0,30}\b(?:shares?|units?|stocks?|bonds?|t-?bills?)\b/i.test(text)) return 'buy'
  return direction === 'in' ? 'withdrawal' : 'deposit'
}

function findProvider(text) {
  for (const p of PROVIDERS) {
    if (!p.re.test(text)) continue
    if (p.insurer && (!SAVINGS_WORDS.test(text) || NOT_SAVINGS.test(text))) continue
    return p.name
  }
  return null
}

/**
 * Investment suggestion for an entry, or null.
 * - text: description / SMS body / counterparty, joined
 * - direction: 'out' (money left you: expense) or 'in' (money came to you: income)
 * - category + investmentsCategory: picking the investments budget line is a strong hint
 */
export function suggestInvestment({ text = '', direction = 'out', category = '', investmentsCategory = '' } = {}) {
  const t = String(text || '')
  const provider = findProvider(t)
  const generic = !provider && GENERIC_INVESTMENT.test(t) && !NOT_SAVINGS.test(t)
  const byCategory = Boolean(investmentsCategory) && category === investmentsCategory
  if (!provider && !generic && !byCategory) return null

  const tx_type = txTypeFrom(t, direction)
  let reason
  if (provider) reason = `${provider} is an investment or savings provider`
  else if (generic) reason = 'The description mentions an investment'
  else reason = `${category} is your investments budget line`
  return {
    destination: 'investment',
    asset: provider || null,
    tx_type,
    confidence: provider || (generic && byCategory) ? 'high' : 'medium',
    reason,
  }
}

/** Words that say a manually typed "expense" was really money coming in. */
export function looksLikeIncome(text) {
  return INCOME_WORDS.test(String(text || ''))
}

/** Words that say the money only moved between your own accounts. */
export function looksLikeOwnTransfer(text) {
  return OWN_TRANSFER_WORDS.test(String(text || ''))
}

const STOP = new Set(['the', 'and', 'for', 'bill', 'payment', 'paid', 'pay', 'monthly', 'fees', 'fee', 'my', 'to', 'of'])
function tokens(s) {
  return String(s || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2 && !STOP.has(w))
}

function dayDiff(a, b) {
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000)
}

/**
 * The bill this expense probably pays: same name word, due within 10 days of the date,
 * and (when both have amounts) within 25% of the bill amount. Auto-logged bills are
 * skipped: they log themselves, so a match there means a duplicate, handled elsewhere.
 */
export function matchBill({ text = '', amount = 0, date = '' } = {}, bills = []) {
  const words = new Set(tokens(text))
  if (!words.size || !date) return null
  let best = null
  for (const b of bills || []) {
    if (!b.active || b.kind !== 'expense' || !b.next_due) continue
    const shared = tokens(b.name).filter((w) => words.has(w))
    if (!shared.length) continue
    const gap = Math.abs(dayDiff(date, b.next_due))
    if (gap > 10) continue
    const billAmount = Number(b.amount) || 0
    if (amount > 0 && billAmount > 0 && Math.abs(amount - billAmount) / billAmount > 0.25) continue
    const score = shared.length * 10 - gap
    if (!best || score > best.score) best = { bill: b, score }
  }
  return best ? { destination: 'bill', bill: best.bill, reason: `Looks like your ${best.bill.name} bill` } : null
}

/**
 * Best suggestion for a manually typed expense, most useful first:
 * investment › bill › income › own transfer. Returns null when it looks right as is.
 */
export function routeExpense({ text, category, amount, date }, { investmentsCategory = '', emergencyCategory = '', bills = [] } = {}) {
  if (emergencyCategory && category === emergencyCategory) {
    return { destination: 'investment', asset: emergencyCategory, tx_type: 'deposit', emergency: true, confidence: 'high', reason: 'Money you put away is still yours' }
  }
  const inv = suggestInvestment({ text, direction: 'out', category, investmentsCategory })
  if (inv) return inv
  const bill = matchBill({ text, amount, date }, bills)
  if (bill) return bill
  if (looksLikeIncome(text)) return { destination: 'income', reason: 'This sounds like money you received' }
  if (looksLikeOwnTransfer(text)) {
    return { destination: 'transfer', reason: "Moving money between your own accounts isn't spending" }
  }
  return null
}

/**
 * An SMS transaction that is really an investment: money sent to a provider (deposit)
 * or received from one (withdrawal / dividend). Returns the investment fields or null.
 */
export function routeSmsTx(tx, { investmentsCategory = '' } = {}) {
  if (!tx || tx.kind === 'skip') return null
  const direction = tx.kind === 'income' ? 'in' : 'out'
  const text = `${tx.counterparty || ''} ${tx.reason || ''} ${tx.raw || ''}`
  const inv = suggestInvestment({ text, direction, investmentsCategory })
  if (!inv || inv.confidence !== 'high') return null
  return { ...inv, asset: inv.asset || tx.counterparty || 'Investment' }
}

/**
 * Investment rows already logged that this expense duplicates: same amount, within
 * 5 days, money going in (deposit or buy).
 */
export function findInvestmentTwin(expense, investmentTxs = []) {
  const amount = Number(expense.amount) || 0
  if (!amount || !expense.date) return null
  return (
    investmentTxs.find(
      (t) =>
        (t.tx_type === 'deposit' || t.tx_type === 'buy') &&
        Math.abs(Math.abs(Number(t.amount) || 0) - amount) < 1 &&
        Math.abs(dayDiff(String(t.date), expense.date)) <= 5,
    ) || null
  )
}
