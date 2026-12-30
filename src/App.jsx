import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { AuthProvider } from './context/AuthProvider'
import { SettingsProvider } from './context/SettingsProvider'
import { SpaceProvider } from './context/SpaceProvider'
import { SpaceSettingsOverlay } from './context/SpaceSettingsOverlay'
import { useAuth } from './context/useAuth'
import Nav from './components/Nav'
import Dashboard from './pages/Dashboard'
// Every page but the first one loads when it's first opened, so the app starts faster.
const Expenses = lazy(() => import('./pages/Expenses'))
const Trackers = lazy(() => import('./pages/Trackers'))
const TrackerDetail = lazy(() => import('./pages/TrackerDetail'))
const Goals = lazy(() => import('./pages/Goals'))
const Reports = lazy(() => import('./pages/Reports'))
const Investments = lazy(() => import('./pages/Investments'))
const Income = lazy(() => import('./pages/Income'))
const Profile = lazy(() => import('./pages/Profile'))
const Settings = lazy(() => import('./pages/Settings'))
const Admin = lazy(() => import('./pages/Admin'))
const Shared = lazy(() => import('./pages/Shared'))
const Bills = lazy(() => import('./pages/Bills'))
const Budget = lazy(() => import('./pages/Budget'))
const Shopping = lazy(() => import('./pages/Shopping'))
import Login from './pages/Login'
import Landing from './pages/Landing'
import RecurringRunner from './components/RecurringRunner'
import OfflineSync from './components/OfflineSync'
import SharedInvitePrompt from './components/SharedInvitePrompt'
import SharedLiveUpdates from './components/SharedLiveUpdates'
import { useAdminRole } from './lib/adminService'
import { Spinner } from './components/UI'
import { useGoogleSheetSync } from './lib/useGoogleSheetSync'
import TrackingReminderRunner from './components/TrackingReminderRunner'
import PlanReminderRunner from './components/PlanReminderRunner'
import ToastProvider from './components/ToastProvider'
import ConfettiHost from './components/ConfettiHost'
import ConfirmHost from './components/ConfirmHost'
import SectionTabs from './components/SectionTabs'
import DemoBanner from './components/DemoBanner'
import OnboardingGate from './components/OnboardingGate'
import IncomingSmsPrompt from './components/IncomingSmsPrompt'
import WelcomeTips from './components/WelcomeTips'
import { isNativeApp } from './lib/native'
import { hideSplash, markWelcomeSeen, welcomeSeen } from './lib/splash'

import { ThemeContext } from './context/themeContext'
import { applyTheme, resolveInitialMode, resolveInitialPalette } from './lib/themes'
import './index.css'


function GoogleSheetSyncRunner() {
  useGoogleSheetSync()
  return null
}

function AppRoutes({ theme, onToggleTheme }) {
  const { user, loading, passwordRecovery } = useAuth()
  const location = useLocation()
  const { role: adminRole, loading: adminLoading } = useAdminRole(user?.id)
  // First launch of the app (not the website, which has its landing page): show the tips once.
  const [showWelcome, setShowWelcome] = useState(() => isNativeApp && !welcomeSeen())
  // In the app, the tips' button goes straight on to creating an account.
  const [landingAuth, setLandingAuth] = useState(null)

  useEffect(() => {
    if (!loading) hideSplash()
  }, [loading])

  if (loading) {
    return (
      <div className="auth-page">
        <Spinner />
      </div>
    )
  }

  // Password-reset links land on the plain form; everyone else signed out sees the landing page.
  if (passwordRecovery) {
    return <Login />
  }
  if (!user) {
    if (showWelcome) {
      return (
        <WelcomeTips
          onDone={() => {
            markWelcomeSeen()
            setLandingAuth('signup')
            setShowWelcome(false)
          }}
        />
      )
    }
    return <Landing initialAuth={landingAuth} />
  }

  return (
    <SettingsProvider>
      <SpaceProvider>
      <SpaceSettingsOverlay>
      <ToastProvider>
      <GoogleSheetSyncRunner />
      <TrackingReminderRunner />
      <ConfettiHost />
      <ConfirmHost />
      <OnboardingGate />
      <IncomingSmsPrompt />
      <SharedInvitePrompt />
      <SharedLiveUpdates />
      <RecurringRunner />
      <PlanReminderRunner />
      <OfflineSync />
      <div className="app-shell">
        <Nav theme={theme} onToggleTheme={onToggleTheme} isAdmin={Boolean(adminRole)} />
        {/* Keyed by path so each page fades in when you move between them. */}
        <main className="main-content route-enter" key={location.pathname}>
          <DemoBanner />
          <SectionTabs />
          <Suspense fallback={<Spinner />}>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/expenses" element={<Expenses />} />
            <Route path="/income" element={<Income />} />
            <Route path="/trackers" element={<Trackers />} />
            <Route path="/trackers/:trackerId" element={<TrackerDetail />} />
            <Route path="/gym" element={<Navigate to="/trackers/gym" replace />} />
            <Route path="/goals" element={<Goals />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/investments" element={<Investments />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/shared" element={<Shared />} />
            <Route path="/bills" element={<Bills />} />
            <Route path="/budget" element={<Budget />} />
            <Route path="/shopping" element={<Shopping />} />
            <Route
              path="/admin"
              element={
                adminLoading ? <Spinner /> : adminRole ? <Admin role={adminRole} currentUserId={user.id} /> : <Navigate to="/" replace />
              }
            />
          </Routes>
          </Suspense>
        </main>
      </div>
      </ToastProvider>
      </SpaceSettingsOverlay>
      </SpaceProvider>
    </SettingsProvider>
  )
}

export default function App() {
  const [theme, setTheme] = useState(resolveInitialMode)
  const [palette, setPalette] = useState(resolveInitialPalette)

  useEffect(() => {
    applyTheme(theme, palette)
  }, [theme, palette])

  const toggleTheme = useCallback(() => setTheme((t) => (t === 'dark' ? 'light' : 'dark')), [])
  const themeValue = useMemo(
    () => ({ mode: theme, palette, setMode: setTheme, setPalette, toggleMode: toggleTheme }),
    [theme, palette, toggleTheme],
  )

  return (
    <ThemeContext.Provider value={themeValue}>
      <BrowserRouter>
        <AuthProvider>
          <AppRoutes theme={theme} onToggleTheme={toggleTheme} />
        </AuthProvider>
      </BrowserRouter>
    </ThemeContext.Provider>
  )
}
