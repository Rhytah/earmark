import { useEffect, useMemo, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import {
  Activity,
  CalendarClock,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Plus,
  PieChart,
  Receipt,
  Coins,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react'
import { useAppSettings } from '../context/useAppSettings'
import { useAuth } from '../context/useAuth'
import { enabledTrackers, getTrackerIcon } from '../lib/trackers'
import { displayNameOf } from '../lib/userDisplay'
import { useSpace } from '../context/useSpace'
import SpaceSwitcher from './SpaceSwitcher'
import { inGroup } from '../lib/navGroups'

const coreLinks = [
  { to: '/', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/profile', icon: Sparkles, label: 'Profile' },
  { to: '/budget', icon: Coins, label: 'Budget' },
  { to: '/expenses', icon: Receipt, label: 'Expenses' },
  { to: '/income', icon: Wallet, label: 'Income' },
  { to: '/bills', icon: CalendarClock, label: 'Bills' },
  { to: '/goals', icon: TrendingUp, label: 'Goals' },
  { to: '/investments', icon: Landmark, label: 'Investments' },
  { to: '/reports', icon: PieChart, label: 'Reports' },
  { to: '/shared', icon: Users, label: 'Shared' },
  { to: '/settings', icon: Settings, label: 'Settings' },
]

export default function Nav({ theme, onToggleTheme, isAdmin = false }) {
  const { settings } = useAppSettings()
  const { user, signOut } = useAuth()
  const { activeSpace, setActiveSpaceId } = useSpace()
  const email = user?.email ?? ''
  const displayName = displayNameOf(user)
  const location = useLocation()
  const [mobileOpen, setMobileOpen] = useState(false)
  // Title shown in the phone header once the page's own title scrolls under it.
  const [pinned, setPinned] = useState({ path: '', title: '' })

  const links = useMemo(() => {
    const trackers = enabledTrackers(settings.trackers)
    const trackerLinks =
      trackers.length === 1
        ? [
            {
              to: `/trackers/${trackers[0].id}`,
              icon: getTrackerIcon(trackers[0].icon),
              label: trackers[0].label,
            },
          ]
        : trackers.length > 1
          ? [{ to: '/trackers', icon: Activity, label: 'Trackers' }]
          : []

    const adminLinks = isAdmin ? [{ to: '/admin', icon: ShieldCheck, label: 'Admin' }] : []
    return [coreLinks[0], coreLinks[1], ...trackerLinks, ...coreLinks.slice(2), ...adminLinks]
  }, [settings.trackers, isAdmin])

  useEffect(() => {
    setMobileOpen(false)
  }, [location.pathname])

  useEffect(() => {
    const path = location.pathname
    let io = null
    let raf = 0
    let tries = 0
    // Pages render their title after mount (sometimes after data loads), so poll briefly for it.
    const attach = () => {
      const h1 = document.querySelector('.main-content .page-title')
      const header = document.querySelector('.nav-mobile-header')
      if (!h1 || !header) {
        if (tries++ < 90) raf = requestAnimationFrame(attach)
        return
      }
      const headerH = header.offsetHeight || 56
      io = new IntersectionObserver(
        ([entry]) => {
          const under = !entry.isIntersecting && entry.boundingClientRect.top < headerH
          const title = path === '/' ? 'Home' : h1.textContent.trim()
          setPinned(under ? { path, title } : { path: '', title: '' })
        },
        { rootMargin: `-${headerH}px 0px 0px 0px` },
      )
      io.observe(h1)
    }
    attach()
    return () => {
      cancelAnimationFrame(raf)
      io?.disconnect()
    }
  }, [location.pathname])

  const pinnedTitle = pinned.path === location.pathname ? pinned.title : ''

  useEffect(() => {
    document.body.style.overflow = mobileOpen ? 'hidden' : ''
    return () => {
      document.body.style.overflow = ''
    }
  }, [mobileOpen])

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setMobileOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const closeMobile = () => setMobileOpen(false)
  const openMobile = () => setMobileOpen(true)

  const navBody = (
    <>
      <div className="nav-brand">
        <span className="nav-brand-mark" aria-hidden>
          💰
        </span>
        <span className="nav-brand-title">{settings.app_title}</span>
      </div>
      <SpaceSwitcher onSwitched={closeMobile} />
      {links.map((item) => {
        const LinkIcon = item.icon
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            className={({ isActive }) => (isActive ? 'nav-link nav-link-active' : 'nav-link')}
            onClick={closeMobile}
          >
            <LinkIcon size={18} strokeWidth={2} />
            {item.label}
          </NavLink>
        )
      })}
      <div className="nav-sidebar-footer">
        {displayName && (
          <div className="nav-user-name" title={displayName}>
            {displayName}
          </div>
        )}
        {email && (
          <div className="nav-user-email" title={email}>
            {email}
          </div>
        )}
        <button
          type="button"
          className="nav-theme-toggle"
          onClick={onToggleTheme}
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
        >
          {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
        </button>
        <button type="button" className="nav-sign-out" onClick={() => void signOut()} aria-label="Sign out">
          <LogOut size={16} />
          <span>Sign out</span>
        </button>
      </div>
    </>
  )

  return (
    <>
      <header className={`nav-mobile-header${pinnedTitle ? ' nav-mobile-header-scrolled' : ''}`}>
        <button
          type="button"
          className="nav-mobile-menu-btn"
          onClick={mobileOpen ? closeMobile : openMobile}
          aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
          aria-expanded={mobileOpen}
          aria-controls="mobile-nav-drawer"
        >
          {mobileOpen ? <X size={22} strokeWidth={2} /> : <Menu size={22} strokeWidth={2} />}
        </button>
        <div className="nav-mobile-brand">
          <span className="nav-brand-mark" aria-hidden>
            💰
          </span>
          <span className="nav-brand-title">{settings.app_title}</span>
        </div>
        <div className="nav-mobile-title" aria-hidden>
          {pinnedTitle}
        </div>
        {activeSpace && (
          <button
            type="button"
            className="space-chip"
            onClick={() => setActiveSpaceId(null)}
            title="Viewing a shared profile. Tap to go back to personal."
            aria-label={`Viewing ${activeSpace.name}. Switch back to personal.`}
          >
            <Users size={13} />
            <span>{activeSpace.name}</span>
            <X size={12} />
          </button>
        )}
      </header>

      <button
        type="button"
        className={`nav-mobile-backdrop${mobileOpen ? ' nav-mobile-backdrop-open' : ''}`}
        aria-label="Close menu"
        onClick={closeMobile}
        tabIndex={mobileOpen ? 0 : -1}
      />

      <nav
        id="mobile-nav-drawer"
        className={`nav-mobile-drawer${mobileOpen ? ' nav-mobile-drawer-open' : ''}`}
        aria-label="Mobile navigation"
        aria-hidden={!mobileOpen}
      >
        {navBody}
      </nav>

      {/* Phone: thumb-reach tab bar. Money and Plan each cover a few pages (see SectionTabs). */}
      <nav className="nav-tabbar" aria-label="Quick navigation">
        <NavLink to="/" end className="nav-tab">
          <LayoutDashboard size={20} />
          <span>Home</span>
        </NavLink>
        <Link
          to="/expenses"
          className={`nav-tab${inGroup(location.pathname, 'money') ? ' active' : ''}`}
          aria-current={inGroup(location.pathname, 'money') ? 'page' : undefined}
        >
          <Receipt size={20} />
          <span>Money</span>
        </Link>
        <Link to="/expenses?add=1" className="nav-tab-add" aria-label="Add expense">
          <Plus size={26} strokeWidth={2.5} />
        </Link>
        <Link
          to="/goals"
          className={`nav-tab${inGroup(location.pathname, 'plan') ? ' active' : ''}`}
          aria-current={inGroup(location.pathname, 'plan') ? 'page' : undefined}
        >
          <TrendingUp size={20} />
          <span>Plan</span>
        </Link>
        <button
          type="button"
          className={`nav-tab${mobileOpen || inGroup(location.pathname, 'more') ? ' active' : ''}`}
          onClick={mobileOpen ? closeMobile : openMobile}
          aria-expanded={mobileOpen}
          aria-controls="mobile-nav-drawer"
        >
          <Menu size={20} />
          <span>More</span>
        </button>
      </nav>

      <nav className="nav-sidebar" aria-label="Main navigation">
        {navBody}
      </nav>
    </>
  )
}
