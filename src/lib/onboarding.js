import { DEFAULT_APP_SETTINGS } from './constants'

/**
 * Show first-run setup only to people who haven't done (or skipped) it and are
 * still blank, or on the example settings accounts used to start with. Anyone who already
 * customised Earmark is left alone.
 */
export function needsOnboarding(user, settings) {
  if (!user || !settings) return false
  if (user.user_metadata?.onboarded_at) return false
  const sameSalary = Number(settings.salary) === Number(DEFAULT_APP_SETTINGS.salary)
  const names = (list) => (list || []).map((b) => b.category).join('|')
  const sameBudget = names(settings.budget) === names(DEFAULT_APP_SETTINGS.budget)
  const blank = !Number(settings.salary) && !settings.budget?.length
  return blank || (sameSalary && sameBudget)
}

/** Suggested budget lines as a share of monthly income. `on` = selected by default. */
export const SUGGESTED_CATEGORIES = [
  { category: 'Housing & utilities', share: 0.3, type: 'fixed', color: '#3dbe7a', emoji: '🏠', on: true },
  { category: 'Groceries', share: 0.15, type: 'variable', color: '#ff8c5a', emoji: '🛒', on: true },
  { category: 'Transport', share: 0.08, type: 'fixed', color: '#38bdf8', emoji: '🚌', on: true },
  { category: 'Airtime & data', share: 0.03, type: 'fixed', color: '#22d3ee', emoji: '📱', on: true },
  { category: 'Dining & misc', share: 0.05, type: 'variable', color: '#ffb347', emoji: '🍽️', on: true },
  { category: 'Subscriptions', share: 0.03, type: 'fixed', color: '#f472b6', emoji: '📺', on: false },
  { category: 'Family support', share: 0.05, type: 'variable', color: '#fb7185', emoji: '👨‍👩‍👧', on: false },
  { category: 'Health', share: 0.03, type: 'variable', color: '#34d399', emoji: '🩺', on: false },
  { category: 'School fees', share: 0.1, type: 'fixed', color: '#a3e635', emoji: '🎒', on: false },
  { category: 'Gym', share: 0.03, type: 'fixed', color: '#a78bfa', emoji: '🏋️', on: false },
  { category: 'Emergency fund', share: 0.1, type: 'savings', color: '#10b981', emoji: '🛟', on: true },
  { category: 'Investments', share: 0.1, type: 'savings', color: '#5b8cff', emoji: '📈', on: true },
]

/** Round to a friendly amount (nearest 5,000, minimum 5,000). */
export function suggestAmount(income, share) {
  const raw = Number(income || 0) * share
  return Math.max(5000, Math.round(raw / 5000) * 5000)
}
