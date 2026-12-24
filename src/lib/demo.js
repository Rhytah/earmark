/**
 * "Try it with sample data": a throwaway anonymous account filled with demo
 * data, so anyone (and App Store review) can look around without signing up.
 *
 * Needs "Allow anonymous sign-ins" on in Supabase → Authentication → Sign In / Providers.
 */
import { supabase } from './supabase'
import { buildDemoData } from './demoData'
import { investmentRow, saveInvestmentRows } from './entryMoves'

export const isDemoUser = (user) => Boolean(user?.is_anonymous || user?.user_metadata?.demo)

export async function startDemo() {
  const { data, error } = await supabase.auth.signInAnonymously({
    options: { data: { demo: true, display_name: 'Demo', onboarded_at: new Date().toISOString() } },
  })
  if (error) {
    const off = /anonymous/i.test(error.message) && /disabled|not enabled/i.test(error.message)
    throw new Error(off ? 'The demo is switched off right now. Create a free account instead.' : error.message)
  }
  await seedDemo()
  return data.user
}

/** Fill the signed-in demo account. Safe to call twice: it only seeds once. */
export async function seedDemo(today = new Date()) {
  const { data: u } = await supabase.auth.getUser()
  if (!u?.user || u.user.user_metadata?.demo_seeded) return
  const { expenses, income, investments, goals, bills } = buildDemoData(today)

  const fail = (what, error) => {
    if (error) throw new Error(`Could not set up the demo (${what}): ${error.message}`)
  }
  fail('expenses', (await supabase.from('expenses').insert(expenses)).error)
  fail('income', (await supabase.from('income_entries').insert(income)).error)
  fail('bills', (await supabase.from('recurring_items').insert(bills)).error)
  for (const { goal, contributions } of goals) {
    const { data: g, error } = await supabase.from('savings_goals').insert(goal).select('id').single()
    fail('goals', error)
    fail('goals', (await supabase.from('savings_contributions').insert(contributions.map((c) => ({ ...c, goal_id: g.id })))).error)
  }
  fail('investments', (await saveInvestmentRows(investments.map(investmentRow))).error)
  await supabase.auth.updateUser({ data: { demo_seeded: true } })

  for (const e of ['expenses-synced', 'income-changed', 'investments-changed', 'recurring-changed', 'goals-changed']) {
    window.dispatchEvent(new CustomEvent(`earmark:${e}`))
  }
}
