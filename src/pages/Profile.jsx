import { useMemo } from 'react'
import { usePersonalSettings } from '../context/usePersonalSettings'
import { useExpensesHistory } from '../lib/hooks'
import { getCurrentMonth } from '../lib/constants'
import { buildSpendingProfile } from '../lib/spendingProfile'
import { totalMonthlyIncome } from '../lib/income'
import { addMonths, buildSpendingTrends } from '../lib/spendingTrends'
import { useSpendingGamification } from '../lib/useSpendingGamification'
import SpendingProfileGame from '../components/SpendingProfileGame'
import ProfileGamificationDetails from '../components/ProfileGamificationDetails'
import ProfileTrends from '../components/ProfileTrends'
import SpendingProfile from '../components/SpendingProfile'
import { Spinner } from '../components/UI'
import ProfileIdentityCard from '../components/ProfileIdentityCard'
import YearWrappedCard from '../components/YearWrappedCard'

// Spending personality and badges are yours: everything you logged, in any space.
const MINE = { space: 'mine' }

export default function Profile() {
  const { settings } = usePersonalSettings()
  const { budget } = settings
  const monthlyIncome = totalMonthlyIncome(settings)
  const month = getCurrentMonth()
  const { expenses, loading } = useExpensesHistory(7, month, MINE)

  // Trends compare six finished months; the personality covers six months including this one.
  const profileExpenses = useMemo(() => {
    const from = `${addMonths(month, -5)}-01`
    return expenses.filter((e) => e.date >= from)
  }, [expenses, month])

  const spendingProfile = useMemo(
    () => buildSpendingProfile(profileExpenses, { salary: monthlyIncome, budget }),
    [profileExpenses, monthlyIncome, budget],
  )

  const trends = useMemo(
    () => buildSpendingTrends(expenses, { income: monthlyIncome, budget }),
    [expenses, monthlyIncome, budget],
  )

  const spendingGame = useSpendingGamification(spendingProfile)

  return (
    <div className="page profile-page">
      <header className="page-header">
        <div>
          <h1 className="page-title">Profile</h1>
          <p className="page-subtitle">Your account, spending personality, progress, and habits</p>
        </div>
      </header>

      <ProfileIdentityCard />
      <YearWrappedCard />

      {loading ? (
        <Spinner />
      ) : (
        <>
          <SpendingProfileGame profile={spendingProfile} game={spendingGame} fullPage />
          <ProfileTrends trends={trends} />
          <ProfileGamificationDetails game={spendingGame} />
          <SpendingProfile profile={spendingProfile} />
        </>
      )}
    </div>
  )
}
