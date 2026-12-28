/**
 * Sample data for the "Try it with sample data" demo: three months of an
 * ordinary Kampala budget, built relative to `today` so it always looks current.
 * Pure — src/lib/demo.js saves it.
 */
import { EMERGENCY_SOURCE } from './setAside'

const pad = (n) => String(n).padStart(2, '0')
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** [day of month, category, description, amount, payment method] */
const MONTH = [
  [1, 'Housing & utilities', 'Rent', 750000, 'Bank transfer'],
  [2, 'Groceries', 'Carrefour', 85000, 'Card'],
  [3, 'Transport', 'Boda to work', 8000, 'Mobile money'],
  [4, 'Subscriptions', 'DSTV Compact', 89000, 'Mobile money'],
  [5, 'Dining & misc', 'Lunch at Cafe Javas', 42000, 'Card'],
  [6, 'Transport', 'Boda to work', 8000, 'Mobile money'],
  [7, 'Housing & utilities', 'Yaka electricity', 60000, 'Mobile money'],
  [8, 'Gym', 'Gym session', 25000, 'Cash'],
  [9, 'Groceries', 'Nakasero market', 54000, 'Cash'],
  [11, 'Transport', 'Taxi to town', 5000, 'Cash'],
  [12, 'Housing & utilities', 'NWSC water', 35000, 'Mobile money'],
  [13, 'Subscriptions', 'MTN data bundle', 50000, 'Mobile money'],
  [14, 'Dining & misc', 'Rolex and chai', 6000, 'Cash'],
  [15, 'Gym', 'Gym session', 25000, 'Cash'],
  [16, 'Groceries', 'Capital Shoppers', 120000, 'Card'],
  [18, 'Transport', 'Fuel', 100000, 'Card'],
  [20, 'Dining & misc', 'Dinner out', 95000, 'Card'],
  [21, 'Subscriptions', 'Netflix', 40000, 'Card'],
  [22, 'Gym', 'Gym session', 25000, 'Cash'],
  [23, 'Groceries', 'Market run', 64000, 'Cash'],
  [26, 'Transport', 'Boda to work', 8000, 'Mobile money'],
  [28, 'Groceries', 'Supermarket', 98000, 'Card'],
]

/** A little different each month, so the month review has something to say. */
const FACTORS = [1.08, 0.94, 1]

export function buildDemoData(today = new Date()) {
  const expenses = []
  const income = []
  const investments = []
  for (let back = 2; back >= 0; back--) {
    const first = new Date(today.getFullYear(), today.getMonth() - back, 1)
    const lastDay = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
    const factor = FACTORS[2 - back]
    const at = (day) => new Date(first.getFullYear(), first.getMonth(), Math.min(day, lastDay))
    const happened = (d) => back > 0 || d <= today
    for (const [day, category, description, amount, payment_method] of MONTH) {
      const d = at(day)
      if (!happened(d)) continue
      // Fixed costs stay fixed; everyday spending moves with the month.
      const fixed = ['Rent', 'DSTV Compact', 'Netflix', 'Gym session'].includes(description)
      const value = fixed ? amount : Math.round((amount * factor) / 500) * 500
      expenses.push({ date: iso(d), category, description, amount: value, payment_method, source: 'manual' })
    }
    if (happened(at(15))) income.push({ date: iso(at(15)), source: 'Other', description: 'Weekend photography gig', amount: 350000, payment_method: 'Mobile money' })
    if (happened(at(28))) income.push({ date: iso(at(28)), source: 'Salary', description: 'Salary', amount: 3000000, payment_method: 'Bank transfer' })
    if (happened(at(10))) investments.push({ date: iso(at(10)), asset: 'Sanlam Unit Trust', tx_type: 'deposit', amount: 300000, notes: 'Monthly top-up', ref: `demo-sanlam-${iso(first)}` })
    if (happened(at(25))) investments.push({ date: iso(at(25)), asset: 'Emergency fund', tx_type: 'deposit', amount: 200000, notes: 'Monthly saving', source: EMERGENCY_SOURCE, ref: `demo-emergency-${iso(first)}` })
  }
  const lastMonth = new Date(today.getFullYear(), today.getMonth() - 1, 20)
  investments.push({ date: iso(lastMonth), asset: 'Sanlam Unit Trust', tx_type: 'dividend', amount: 18500, notes: 'Interest', ref: `demo-sanlam-int-${iso(lastMonth)}` })

  const monthsAgo = (n, day) => iso(new Date(today.getFullYear(), today.getMonth() - n, day))
  const goals = [
    {
      goal: { name: 'School fees', target: 3000000, target_date: iso(new Date(today.getFullYear(), today.getMonth() + 5, 1)), color: '#a3e635' },
      contributions: [
        { amount: 600000, date: monthsAgo(2, 28), note: 'From salary' },
        { amount: 500000, date: monthsAgo(1, 28), note: 'From salary' },
        { amount: 750000, date: monthsAgo(0, 5), note: 'Bonus' },
      ],
    },
    {
      goal: { name: 'New phone', target: 1800000, target_date: null, color: '#38bdf8' },
      contributions: [{ amount: 400000, date: monthsAgo(1, 15), note: 'Gig money' }],
    },
  ]

  // Bills: the next time each one is due, from today.
  const nextOn = (day) => {
    const d = new Date(today.getFullYear(), today.getMonth(), day)
    if (iso(d) < iso(today)) d.setMonth(d.getMonth() + 1)
    return iso(d)
  }
  const bills = [
    { name: 'Rent', category: 'Housing & utilities', amount: 750000, payment_method: 'Bank transfer', day: 1 },
    { name: 'DSTV Compact', category: 'Subscriptions', amount: 89000, payment_method: 'Mobile money', day: 4 },
    { name: 'Netflix', category: 'Subscriptions', amount: 40000, payment_method: 'Card', day: 21 },
  ].map(({ day, ...b }) => {
    const due = nextOn(day)
    return { ...b, kind: 'expense', frequency: 'monthly', anchor_date: due, period_index: 0, next_due: due, remind_days_before: 3 }
  })

  return { expenses, income, investments, goals, bills }
}
