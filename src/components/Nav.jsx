import { useEffect, useMemo, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import {
  Activity,
  CalendarClock,
  ChevronDown,
  Coins,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  PieChart,
  Receipt,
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
import { displayNameOf } from '../lib/userDisplay'
import { useSpace } from '../context/useSpace'
import SpaceSwitcher from './SpaceSwitcher'
import { inGroup } from '../lib/navGroups'

/**
 * The same groups as the phone tab bar (see navGroups): Home, Money, Plan, then Insights.
 * `inTabBar` sections are reachable from the phone tab bar, so the More drawer skips them.
 */
const SECTIONS = [
  { id: 'home', inTabBar: true, links: [{ to: '/', icon: LayoutDashboard, label: 'Home' }] },
  {
    id: 'money',
    title: 'Money',
    inTabBar: true,
    links: [
      { to: '/expenses', icon: Receipt, label: 'Expenses' },
      { to: '/income', icon: Wallet, label: 'Income' },
      { to: '/bills', icon: CalendarClock, label: 'Bills' },
    ],
  },
  {
    id: 'plan',
    title: 'Plan',
    inTabBar: true,
    links: [
      { to: '/budget', icon: Coins, label: 'Budget' },
      { to: '/goals', icon: TrendingUp, label: 'Goals' },
      { to: '/investments', icon: Landmark, label: 'Investments' },
      { to: '/trackers', icon: Activity, label: 'Habits' },
    ],
  },
  {
    id: 'insights',
    title: 'Insights',
    links: [
      { to: '/reports', icon: PieChart, label: 'Reports' },
      { to: '/profile', icon: Sparkles, label: 'Profile' },
    ],
  },
]

const ACCOUNT_LINKS = [
  { to: '/shared', icon: Users, label: 'Shared' },
  { to: '/settings', icon: Settings, label: 'Settings' },
]

function NavItem({ item, onClick, small = false }) {
  const Icon = item.icon
  return (
    <NavLink
      to={item.to}
      end={item.to === '/'}
      className={({ isActive }) => `nav-link${small ? ' nav-link--small' : ''}${isActive ? ' nav-link-active' : ''}`}
      onClick={onClick}
      title={item.label}
    >
      <Icon size={small ? 16 : 18} strokeWidth={2} />
      <span className="nav-link-label">{item.label}</span>
    </NavLink>
  )
}

// Which sidebar sections are folded, and whether the sidebar is shrunk to icons. Remembered per device.
const FOLDED_KEY = 'earmark:nav-folded'
const RAIL_KEY = 'earmark:nav-rail'

function readFolded() {
  try {
    const v = JSON.parse(localStorage.getItem(FOLDED_KEY) || '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

function readRail() {
  try {
    return localStorage.getItem(RAIL_KEY) === '1'
  } catch {
    return false
  }
}

function remember(key, value) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* private mode */
  }
}

const isIn = (pathname, to) => (to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`))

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

  const [folded, setFolded] = useState(readFolded)
  const [rail, setRail] = useState(readRail)

  const toggleSection = (id) =>
    setFolded((list) => {
      const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id]
      remember(FOLDED_KEY, JSON.stringify(next))
      return next
    })

  const toggleRail = () =>
    setRail((on) => {
      remember(RAIL_KEY, on ? '0' : '1')
      return !on
    })

  // The page width follows the sidebar (see --nav-sidebar-width in index.css).
  useEffect(() => {
    document.documentElement.toggleAttribute('data-nav-rail', rail)
    return () => document.documentElement.removeAttribute('data-nav-rail')
  }, [rail])

  const accountLinks = useMemo(
    () => (isAdmin ? [...ACCOUNT_LINKS, { to: '/admin', icon: ShieldCheck, label: 'Admin' }] : ACCOUNT_LINKS),
    [isAdmin],
  )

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

  // The sidebar shows every section; the phone's More drawer only what the tab bar doesn't.
  const navBody = (drawer) => (
    <>
      <div className="nav-brand">
        <span className="nav-brand-mark" aria-hidden>
          💰
        </span>
        <span className="nav-brand-title">{settings.app_title}</span>
      </div>
      <SpaceSwitcher onSwitched={closeMobile} />
      {SECTIONS.filter((sec) => !(drawer && sec.inTabBar)).map((sec) => {
        const headId = `nav-${sec.id}-${drawer ? 'd' : 's'}`
        // Folding is a sidebar thing; the icon strip and the phone drawer always show every link.
        const isFolded = !drawer && !rail && folded.includes(sec.id)
        const holdsCurrent = sec.links.some((l) => isIn(location.pathname, l.to))
        return (
          <div
            key={sec.id}
            className={`nav-section${isFolded ? ' is-folded' : ''}`}
            role="group"
            aria-labelledby={sec.title ? headId : undefined}
          >
            {sec.title &&
              (drawer ? (
                <div className="nav-section-title" id={headId}>
                  {sec.title}
                </div>
              ) : (
                <button
                  type="button"
                  id={headId}
                  className={`nav-section-title nav-section-toggle${isFolded && holdsCurrent ? ' holds-current' : ''}`}
                  aria-expanded={!isFolded}
                  onClick={() => toggleSection(sec.id)}
                >
                  <span>{sec.title}</span>
                  <ChevronDown size={14} className="nav-section-chevron" aria-hidden />
                </button>
              ))}
            <div className="nav-section-links" hidden={isFolded}>
              {sec.links.map((item) => (
                <NavItem key={item.to} item={item} onClick={closeMobile} />
              ))}
            </div>
          </div>
        )
      })}
      <div className="nav-sidebar-footer">
        <div className="nav-section" role="group" aria-label="Account">
          {accountLinks.map((item) => (
            <NavItem key={item.to} item={item} onClick={closeMobile} small />
          ))}
        </div>
        <div className="nav-account">
          <div className="nav-account-who">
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
          </div>
          <button
            type="button"
            className="nav-icon-btn"
            onClick={onToggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          >
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          <button
            type="button"
            className="nav-icon-btn nav-icon-btn--out"
            onClick={() => void signOut()}
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut size={16} />
          </button>
        </div>
        {!drawer && (
          <button
            type="button"
            className="nav-rail-toggle"
            onClick={toggleRail}
            aria-label={rail ? 'Expand the sidebar' : 'Collapse the sidebar'}
            title={rail ? 'Expand the sidebar' : 'Collapse the sidebar'}
            aria-pressed={rail}
          >
            {rail ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
            <span className="nav-link-label">Collapse</span>
          </button>
        )}
      </div>
    </>
  )

  return (
    <>
      <header className={`nav-mobile-header${pinnedTitle ? ' nav-mobile-header-scrolled' : ''}`}>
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
        {navBody(true)}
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
          to="/budget"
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

      <nav className={`nav-sidebar${rail ? ' nav-sidebar--rail' : ''}`} aria-label="Main navigation">
        {navBody(false)}
      </nav>
    </>
  )
}
