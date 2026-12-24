/**
 * The phone tab bar groups pages: Money (budget, expenses, income, bills) and
 * Plan (goals, investments). Everything else lives under More.
 */
export const NAV_GROUPS = {
  money: [
    { to: '/budget', label: 'Budget' },
    { to: '/expenses', label: 'Expenses' },
    { to: '/income', label: 'Income' },
    { to: '/bills', label: 'Bills' },
  ],
  plan: [
    { to: '/goals', label: 'Goals' },
    { to: '/investments', label: 'Investments' },
  ],
}

const MORE = ['/profile', '/reports', '/shared', '/settings', '/trackers', '/admin']

export function groupOf(pathname) {
  for (const [id, pages] of Object.entries(NAV_GROUPS)) {
    if (pages.some((p) => pathname === p.to || pathname.startsWith(`${p.to}/`))) return id
  }
  if (MORE.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return 'more'
  return null
}

export const inGroup = (pathname, id) => groupOf(pathname) === id
