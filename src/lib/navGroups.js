/**
 * One set of groups for every screen size. The sidebar shows them with small headings;
 * the phone tab bar has Home · Money · Plan · More, and SectionTabs switches between
 * the pages inside Money and Plan. Insights and Account live under More.
 */
export const NAV_GROUPS = {
  money: [
    { to: '/expenses', label: 'Expenses' },
    { to: '/income', label: 'Income' },
    { to: '/bills', label: 'Bills' },
  ],
  plan: [
    { to: '/budget', label: 'Budget' },
    { to: '/goals', label: 'Goals' },
    { to: '/investments', label: 'Investments' },
    { to: '/trackers', label: 'Habits' },
  ],
}

/** Pages opened from inside a tab, without a place of their own in it. */
const INSIDE = { '/shopping': 'plan' }

const MORE = ['/profile', '/reports', '/shared', '/settings', '/admin']

const matches = (pathname, to) => pathname === to || pathname.startsWith(`${to}/`)

export function groupOf(pathname) {
  for (const [id, pages] of Object.entries(NAV_GROUPS)) {
    if (pages.some((p) => matches(pathname, p.to))) return id
  }
  for (const [to, id] of Object.entries(INSIDE)) {
    if (matches(pathname, to)) return id
  }
  if (MORE.some((p) => matches(pathname, p))) return 'more'
  return null
}

export const inGroup = (pathname, id) => groupOf(pathname) === id
