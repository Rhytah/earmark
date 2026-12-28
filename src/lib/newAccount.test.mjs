import test from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { BLANK_APP_SETTINGS, DEFAULT_APP_SETTINGS } from './constants.js'
import { needsOnboarding } from './onboarding.js'

// settingsDb's imports reach the Supabase client, which needs app config. Nothing here uses it.
register(
  'data:text/javascript,' +
    encodeURIComponent(`
export async function resolve(specifier, context, next) {
  if (specifier === './supabase') return { url: 'data:text/javascript,export const supabase = {}', shortCircuit: true }
  return next(specifier, context)
}`),
  import.meta.url,
)
const { mergeDefaults, rowToSettings, settingsToRow } = await import('./settingsDb.js')

const user = { user_metadata: {} }
const fresh = () => rowToSettings(settingsToRow(BLANK_APP_SETTINGS, 'u1'))

test('a new account has no amounts, goals or habits', () => {
  const s = fresh()
  assert.equal(s.salary, 0)
  assert.deepEqual(s.budget, [])
  assert.deepEqual(s.investment_goals, [])
  assert.equal(s.emergency_fund_target, 0)
  assert.deepEqual(s.trackers, [])
  assert.ok(s.payment_methods.length)
})

test('saving other settings keeps a new account blank', () => {
  const s = rowToSettings(settingsToRow(mergeDefaults({ ...fresh(), app_title: 'Mine' }), 'u1'))
  assert.equal(s.app_title, 'Mine')
  assert.deepEqual([s.budget, s.investment_goals, s.trackers], [[], [], []])
})

test('setup opens for blank accounts and untouched example settings, not for customised ones', () => {
  assert.equal(needsOnboarding(user, fresh()), true)
  assert.equal(needsOnboarding(user, DEFAULT_APP_SETTINGS), true)
  assert.equal(needsOnboarding({ user_metadata: { onboarded_at: 'x' } }, fresh()), false)
  assert.equal(needsOnboarding(user, { ...fresh(), salary: 900_000 }), false)
})

test('an account saved with the example settings reads back unchanged, Gym habit included', () => {
  const row = { ...settingsToRow(DEFAULT_APP_SETTINGS, 'u1'), trackers: [], gym_category: 'Gym', gym_sessions_per_week: 3 }
  const s = rowToSettings(row)
  assert.equal(s.salary, 3_000_000)
  assert.equal(s.budget.length, 8)
  assert.deepEqual(s.investment_goals, DEFAULT_APP_SETTINGS.investment_goals)
  assert.equal(s.emergency_fund_target, 10_000_000)
  assert.deepEqual(s.trackers.map((t) => t.id), ['gym'])
})

test('removing the last habit keeps it removed', () => {
  const old = rowToSettings({ ...settingsToRow(DEFAULT_APP_SETTINGS, 'u1'), trackers: [], gym_category: 'Gym' })
  assert.deepEqual(rowToSettings(settingsToRow({ ...old, trackers: [] }, 'u1')).trackers, [])
})
