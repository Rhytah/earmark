import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { Btn } from './UI'
import { usePersonalSettings } from '../context/usePersonalSettings'
import { useAuth } from '../context/useAuth'
import { supabase } from '../lib/supabase'
import { displayNameOf, firstNameOf } from '../lib/userDisplay'
import { fmt } from '../lib/constants'
import { SUGGESTED_CATEGORIES, suggestAmount } from '../lib/onboarding'
import { TRACKER_PRESETS, createTrackerFromPreset, getTrackerIcon } from '../lib/trackers'
import { celebrate } from '../lib/celebrate'

const STEPS = ['Income', 'Budget', 'Habits', 'Done']

async function markOnboarded(extra = {}) {
  await supabase.auth.updateUser({ data: { onboarded_at: new Date().toISOString(), ...extra } })
}

export default function OnboardingWizard({ onClose }) {
  const { settings, saveSettings } = usePersonalSettings()
  const { user } = useAuth()
  const navigate = useNavigate()
  const firstName = firstNameOf(user)
  const [name, setName] = useState(() => displayNameOf(user) || '')

  const [step, setStep] = useState(0)
  const [income, setIncome] = useState('')
  const [lines, setLines] = useState(() =>
    SUGGESTED_CATEGORIES.map((c) => ({ ...c, amount: '', touched: false })),
  )
  const [habits, setHabits] = useState({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const incomeNum = Number(String(income).replace(/[^\d.]/g, '')) || 0

  // Amounts follow income until the person edits them.
  const budget = useMemo(
    () =>
      lines.map((l) => ({
        ...l,
        value: l.touched ? Number(l.amount) || 0 : suggestAmount(incomeNum, l.share),
      })),
    [lines, incomeNum],
  )
  const chosen = budget.filter((l) => l.on)
  const planned = chosen.reduce((s, l) => s + l.value, 0)
  const unplanned = incomeNum - planned

  const toggleLine = (category) =>
    setLines((ls) => ls.map((l) => (l.category === category ? { ...l, on: !l.on } : l)))
  const setLineAmount = (category, amount) =>
    setLines((ls) => ls.map((l) => (l.category === category ? { ...l, amount, touched: true } : l)))

  const skip = async () => {
    setSaving(true)
    await markOnboarded()
    setSaving(false)
    onClose()
  }

  const finish = async () => {
    setSaving(true)
    setError('')
    const budgetLines = chosen.map(({ category, value, type, color }) => ({ category, amount: value, type, color }))
    const categoryNames = new Set(budgetLines.map((b) => b.category))
    const trackers = []
    for (const preset of TRACKER_PRESETS) {
      if (!habits[preset.label]) continue
      const linked = categoryNames.has(preset.budget_category) ? preset.budget_category : ''
      trackers.push(createTrackerFromPreset({ ...preset, budget_category: linked }, trackers.map((t) => t.id)))
    }
    const { error: saveError } = await saveSettings({
      ...settings,
      salary: incomeNum,
      extra_income: [],
      budget: budgetLines,
      trackers,
    })
    if (saveError) {
      setSaving(false)
      setError(saveError.message || 'Could not save your setup. Try again.')
      return
    }
    setSaving(false)
    setStep(3)
    celebrate()
  }

  const done = async (to) => {
    const trimmed = name.trim().replace(/\s+/g, ' ').slice(0, 60)
    await markOnboarded(trimmed ? { display_name: trimmed } : {})
    onClose()
    navigate(to)
  }

  return (
    <div className="onboarding" role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
      <div className="onboarding-card">
        <div className="onboarding-top">
          <div className="onboarding-steps" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
            {STEPS.map((s, i) => (
              <span key={s} className={i <= step ? 'onboarding-dot on' : 'onboarding-dot'} />
            ))}
          </div>
          {step < 3 && (
            <button type="button" className="onboarding-skip" onClick={() => void skip()} disabled={saving}>
              Skip setup
            </button>
          )}
        </div>

        {step === 0 && (
          <div className="onboarding-body" key="s0">
            <div className="onboarding-emoji" aria-hidden>👋</div>
            <h2 id="onboarding-title">{firstName ? `Welcome, ${firstName}!` : 'Welcome to Earmark!'}</h2>
            <p className="onboarding-lead">Let&apos;s set things up in under a minute.</p>
            <label className="onboarding-field">
              <span>What should we call you?</span>
              <input
                value={name}
                maxLength={60}
                placeholder={firstName || 'Your name'}
                onChange={(e) => setName(e.target.value)}
                autoComplete="given-name"
              />
            </label>
            <p className="onboarding-question">Roughly how much comes in each month, after tax?</p>
            <label className="onboarding-money">
              <span>UGX</span>
              <input
                inputMode="numeric"
                placeholder="2,500,000"
                value={income}
                onChange={(e) => {
                  const digits = e.target.value.replace(/[^\d]/g, '')
                  setIncome(digits ? fmt(Number(digits)) : '')
                }}
                aria-label="Monthly income in UGX"
              />
            </label>
            <p className="onboarding-hint">Salary plus anything regular. You can add side income later in Settings.</p>
            <div className="onboarding-actions">
              <span />
              <Btn onClick={() => setStep(1)} disabled={incomeNum <= 0}>
                Next <ArrowRight size={15} style={{ verticalAlign: '-3px', marginLeft: 4 }} />
              </Btn>
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="onboarding-body" key="s1">
            <h2 id="onboarding-title">Where does it go?</h2>
            <p className="onboarding-lead">
              Pick what fits your life. We&apos;ve suggested amounts from your income — tap any amount to change it.
            </p>
            <div className="onboarding-cats">
              {budget.map((l) => (
                <div key={l.category} className={l.on ? 'onboarding-cat on' : 'onboarding-cat'}>
                  <button type="button" className="onboarding-cat-toggle" onClick={() => toggleLine(l.category)} aria-pressed={l.on}>
                    <span className="onboarding-cat-emoji" aria-hidden>{l.emoji}</span>
                    <span className="onboarding-cat-name">{l.category}</span>
                    {!l.on && <span className="onboarding-cat-check" aria-hidden />}
                  </button>
                  {l.on && (
                    <input
                      inputMode="numeric"
                      className="onboarding-cat-amount"
                      value={fmt(l.value)}
                      onChange={(e) => setLineAmount(l.category, e.target.value.replace(/[^\d]/g, ''))}
                      aria-label={`${l.category} monthly amount`}
                    />
                  )}
                </div>
              ))}
            </div>
            <div className="onboarding-meter">
              <div className="onboarding-meter-bar">
                <span
                  style={{
                    width: `${Math.min(100, incomeNum ? (planned / incomeNum) * 100 : 0)}%`,
                    background: unplanned < 0 ? 'var(--red)' : 'var(--accent)',
                  }}
                />
              </div>
              <div className="onboarding-meter-text">
                UGX {fmt(planned)} planned of {fmt(incomeNum)} ·{' '}
                {unplanned >= 0 ? (
                  <strong style={{ color: 'var(--green)' }}>UGX {fmt(unplanned)} free</strong>
                ) : (
                  <strong style={{ color: 'var(--red)' }}>UGX {fmt(-unplanned)} over</strong>
                )}
              </div>
            </div>
            <div className="onboarding-actions">
              <Btn variant="ghost" onClick={() => setStep(0)}>
                <ArrowLeft size={15} style={{ verticalAlign: '-3px', marginRight: 4 }} /> Back
              </Btn>
              <Btn onClick={() => setStep(2)} disabled={!chosen.length}>
                Next <ArrowRight size={15} style={{ verticalAlign: '-3px', marginLeft: 4 }} />
              </Btn>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="onboarding-body" key="s2">
            <h2 id="onboarding-title">Any habits to track?</h2>
            <p className="onboarding-lead">
              Optional. Tick off a day when you do it — Earmark shows your streak and what it costs.
            </p>
            <div className="onboarding-habits">
              {TRACKER_PRESETS.map((p) => {
                const Icon = getTrackerIcon(p.icon)
                const on = Boolean(habits[p.label])
                return (
                  <button
                    key={p.label}
                    type="button"
                    className={on ? 'onboarding-habit on' : 'onboarding-habit'}
                    onClick={() => setHabits((h) => ({ ...h, [p.label]: !h[p.label] }))}
                    aria-pressed={on}
                  >
                    <Icon size={22} />
                    <strong>{p.label}</strong>
                    <span>{p.target_per_week}× a week</span>
                  </button>
                )
              })}
            </div>
            {error && <p className="onboarding-error">{error}</p>}
            <div className="onboarding-actions">
              <Btn variant="ghost" onClick={() => setStep(1)} disabled={saving}>
                <ArrowLeft size={15} style={{ verticalAlign: '-3px', marginRight: 4 }} /> Back
              </Btn>
              <Btn onClick={() => void finish()} disabled={saving}>
                {saving ? 'Saving…' : 'Finish setup'}
              </Btn>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="onboarding-body onboarding-done" key="s3">
            <div className="onboarding-emoji" aria-hidden>🎉</div>
            <h2 id="onboarding-title">You&apos;re all set!</h2>
            <p className="onboarding-lead">
              Your budget is ready with {chosen.length} categories
              {unplanned > 0 ? ` and UGX ${fmt(unplanned)} left free each month` : ''}. The best next step is logging
              something you spent today.
            </p>
            <div className="onboarding-actions onboarding-actions-stack">
              <Btn onClick={() => void done('/expenses?add=1')}>Add my first expense</Btn>
              <Btn variant="ghost" onClick={() => void done('/')}>Take me to my dashboard</Btn>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
