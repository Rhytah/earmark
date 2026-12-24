import { NavLink, useLocation } from 'react-router-dom'
import { groupOf, NAV_GROUPS } from '../lib/navGroups'

/** Phones: a switcher across the pages under one tab (Expenses · Income · Bills). */
export default function SectionTabs() {
  const { pathname } = useLocation()
  const pages = NAV_GROUPS[groupOf(pathname)]
  if (!pages) return null
  return (
    <nav className="section-tabs" aria-label="Pages in this section">
      {pages.map((p) => (
        <NavLink key={p.to} to={p.to} className="section-tab">
          {p.label}
        </NavLink>
      ))}
    </nav>
  )
}
