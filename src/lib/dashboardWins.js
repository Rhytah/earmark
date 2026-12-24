/**
 * Small wins worth celebrating on the dashboard. Pure: give it the month's
 * numbers and today's date, get back the one win to show (or null).
 *
 * Each win has a `key` so it is celebrated once — per month, or per day for
 * the daily one — and `confetti` for the big ones.
 */

const pad = (n) => String(n).padStart(2, '0')
const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const monthOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
const monthName = (month) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleString(undefined, { month: 'long' })
}

/**
 * @param {object} p
 * @param {string} p.month           'YYYY-MM' being viewed
 * @param {number} p.income          the month's income basis
 * @param {number} p.remaining       income − used
 * @param {Array}  p.categories      budget lines with { amount, actual, type }
 * @param {Array}  p.expenses        the month's expenses ({ date })
 * @param {Date}  [p.today]
 */
export function pickDashboardWin({ month, income, remaining, categories = [], expenses = [], today = new Date() }) {
  const current = monthOf(today)
  const label = monthName(month)

  // A finished month that ended with money left.
  if (month < current) {
    if (income > 0 && remaining > 0) {
      const left = Math.round((remaining / income) * 100)
      return {
        id: 'month-closed',
        key: `month-closed:${month}`,
        emoji: '🏆',
        title: `${label} closed in the green`,
        text: `You kept ${left}% of your income — every shilling counts.`,
        confetti: true,
      }
    }
    return null
  }
  if (month !== current || !expenses.length) return null

  const day = today.getDate()
  const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate()
  const daysLeft = daysInMonth - day

  // Late in the month and every budgeted spending line is still inside its limit.
  const limited = categories.filter((c) => c.type !== 'unbudgeted' && c.type !== 'savings' && c.amount > 0)
  const unbudgeted = categories.some((c) => c.type === 'unbudgeted' && c.actual > 0)
  if (day >= 15 && limited.length >= 2 && !unbudgeted && limited.every((c) => c.actual <= c.amount) && remaining >= 0) {
    return {
      id: 'all-under',
      key: `all-under:${month}`,
      emoji: '✅',
      title: 'Every category is under its limit',
      text: daysLeft > 0
        ? `${daysLeft} day${daysLeft === 1 ? '' : 's'} of ${label} to go — keep it up.`
        : `Last day of ${label} — you made it.`,
      confetti: true,
    }
  }

  // Yesterday had no spending, and you've been logging (so it isn't just a gap).
  if (day >= 3) {
    const y = new Date(today)
    y.setDate(day - 1)
    const before = new Date(today)
    before.setDate(day - 2)
    const dates = new Set(expenses.map((e) => e.date))
    const loggedAround = dates.has(isoDate(today)) || dates.has(isoDate(before))
    if (!dates.has(isoDate(y)) && loggedAround) {
      return {
        id: 'no-spend',
        key: `no-spend:${isoDate(y)}`,
        emoji: '🧘',
        title: 'No spending yesterday',
        text: 'Your wallet got a day off.',
        confetti: false,
      }
    }
  }

  return null
}
