import { useMemo, useState } from 'react'
import { Download, Loader2, X } from 'lucide-react'
import { fmt } from '../lib/constants'
import { MONTH_TABS, templateInputs } from '../lib/sheetTemplates'

const MONTH_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const BAR = 12

const bar = (num, den) => {
  if (!den) return ''
  const f = Math.max(0, Math.min(BAR, Math.round((BAR * num) / den)))
  return `${'█'.repeat(f)}${'░'.repeat(BAR - f)}  ${Math.round((100 * num) / den)}%`
}

/** Sample descriptions that fit the category, so the preview reads like real life. */
const SAMPLES = [
  [/grocer|food|market/i, ['Weekly shop', 'Market run', 'Bread & milk']],
  [/hous|rent|util/i, ['Rent', 'Electricity token', 'Water bill']],
  [/transport|fuel|travel/i, ['Fuel', 'Boda ride home', 'Taxi to town']],
  [/airtime|data|phone/i, ['Data bundle', 'Airtime top-up']],
  [/dining|eat|misc/i, ['Lunch with team', 'Rolex & chai', 'Dinner out']],
  [/subscri|netflix|stream/i, ['Netflix', 'Spotify', 'DStv']],
  [/gym|fitness|sport/i, ['Gym session', 'Monthly membership']],
  [/family|support/i, ['Support for Mum', 'School shoes']],
  [/health|medic/i, ['Pharmacy', 'Clinic visit']],
  [/school|fees|educ/i, ['Term fees instalment', 'Books']],
  [/emergency|saving/i, ['Monthly transfer']],
  [/invest/i, ['Unit trust top-up']],
]
const describe = (category, i) => {
  const hit = SAMPLES.find(([re]) => re.test(category))
  const options = hit ? hit[1] : ['Purchase']
  return options[i % options.length]
}

/** Deterministic sample spending for every month up to now (the real file starts empty). */
function sampleYear({ year, budget, paymentMethods }) {
  const now = new Date()
  const lastMonth = now.getFullYear() === year ? now.getMonth() : 11
  return MONTH_TABS.map((_, m) => {
    if (m > lastMonth) return []
    const rows = []
    budget.forEach((b, i) => {
      // Skip some categories some months so it looks lived-in, not uniform.
      if ((m + i) % 3 === 2) return
      const monthly = Number(b.amount) || 100000
      const share = 0.55 + (((m * 7 + i * 13) % 9) / 20) // 55%–95% of the line's budget
      const day = Math.min(28, 2 + ((i * 5 + m * 3) % 26))
      rows.push({
        date: `${year}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
        category: b.category,
        description: describe(b.category, m + i),
        amount: Math.round((monthly * share) / 1000) * 1000,
        payment_method: paymentMethods[(m + i) % paymentMethods.length],
        paid_by: (m + i) % 2 ? 'Partner' : 'Me',
      })
    })
    return rows.sort((a, b) => a.date.localeCompare(b.date))
  })
}

/** A spreadsheet-looking grid. rows: arrays of cell objects { v, bg, color, bold, … }. */
function SheetGrid({ widths, rows, theme }) {
  return (
    <div className="xl-grid-wrap">
      <table className="xl-grid">
        <thead>
          <tr>
            <th className="xl-corner" />
            {widths.map((w, i) => (
              <th key={i} className="xl-col" style={{ width: w, minWidth: w }}>
                {LETTERS[i]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r} style={{ height: row.height ?? 24 }}>
              <td className="xl-rownum">{r + 1}</td>
              {widths.map((_, i) => {
                const cell = row.cells?.[i]
                if (cell === null) return null // covered by a colSpan
                const c = cell ?? {}
                return (
                  <td
                    key={i}
                    colSpan={c.span}
                    className={c.className}
                    style={{
                      background: c.bg,
                      color: c.color ?? `#${theme.ink}`,
                      fontWeight: c.bold ? 700 : 400,
                      fontStyle: c.italic ? 'italic' : undefined,
                      textAlign: c.align,
                      fontSize: c.size,
                      fontFamily: c.mono ? 'ui-monospace, Menlo, monospace' : undefined,
                      overflow: c.spill ? 'visible' : undefined,
                    }}
                  >
                    {c.v}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const span = (cell, n) => [{ ...cell, span: n }, ...Array(n - 1).fill(null)]

export default function SheetTemplatePreview({ template, settings, onClose, onDownload, downloading }) {
  const { theme } = template
  const input = useMemo(() => templateInputs(settings), [settings])
  const year = useMemo(() => sampleYear(input), [input])
  const [tab, setTab] = useState('Overview')

  const head = (labels) => labels.map((v, i) => ({ v, bg: `#${theme.primary}`, color: '#fff', bold: true, align: i ? 'center' : 'left', className: 'xl-head' }))
  const money = (n, extra = {}) => ({ v: fmt(n), align: 'right', ...extra })
  const red = (n) => (n < 0 ? { color: '#DC2626', bold: true } : {})

  const monthlyBudget = input.budget.reduce((s, b) => s + (Number(b.amount) || 0), 0)
  const spentIn = (m, cat) => year[m].filter((e) => !cat || e.category === cat).reduce((s, e) => s + e.amount, 0)

  let widths = []
  let rows = []

  if (tab === 'Overview') {
    const wide = template.categories
    widths = wide ? [150, 110, ...Array(12).fill(84), 100, 100, 100] : [150, 110, 110, 110, 120, 170]
    const monthTotals = MONTH_TABS.map((_, m) => spentIn(m))
    const spentYear = monthTotals.reduce((a, b) => a + b, 0)
    const budgetYear = monthlyBudget * 12
    const kpi = (label, value, extra = {}) => [
      { v: label, bg: `#${theme.soft}`, color: '#6B7280', bold: true, size: 11 },
      { v: fmt(value), bg: `#${theme.soft}`, color: `#${theme.primary}`, bold: true, size: 16, ...extra },
    ]
    rows = [
      { height: 40, cells: span({ v: `${input.year} at a glance`, bold: true, size: 20, color: `#${theme.primary}` }, 6) },
      { cells: span({ v: 'Everything here adds up automatically from the month tabs. Just log spending in each month.', italic: true, color: '#6B7280', size: 12 }, 6) },
      { cells: [] },
      { height: 38, cells: [...kpi('Spent so far', spentYear), ...kpi('Year budget', budgetYear), ...kpi('Left for the year', budgetYear - spentYear, red(budgetYear - spentYear))] },
      { cells: [] },
      { height: 30, cells: head(['Month', 'Budget', 'Spent', 'Left', 'Running total', 'Progress']) },
    ]
    let running = 0
    MONTH_TABS.forEach((_, m) => {
      running += monthTotals[m]
      const bg = m % 2 ? `#${theme.band}` : undefined
      rows.push({
        cells: [
          { v: MONTH_LONG[m], bg },
          money(monthlyBudget, { bg }),
          money(monthTotals[m], { bg }),
          money(monthlyBudget - monthTotals[m], { bg, ...red(monthlyBudget - monthTotals[m]) }),
          money(running, { bg }),
          { v: bar(monthTotals[m], monthlyBudget), mono: true, color: `#${theme.primary}`, size: 11, spill: true, bg },
        ],
      })
    })
    rows.push({
      height: 28,
      cells: [
        { v: 'Year total', bold: true },
        money(budgetYear, { bold: true }),
        money(spentYear, { bold: true }),
        money(budgetYear - spentYear, { bold: true, ...red(budgetYear - spentYear) }),
        {},
        {},
      ].map((c) => ({ ...c, bg: `#${theme.soft}` })),
    })

    if (wide) {
      rows.push({ cells: [] }, { height: 28, cells: [{ v: 'By category', bold: true, size: 14 }] })
      rows.push({ height: 30, cells: head(['Category', 'Monthly budget', ...MONTH_TABS, 'Year total', 'Year budget', 'Left']) })
      input.budget.forEach((b, i) => {
        const perMonth = MONTH_TABS.map((_, m) => spentIn(m, b.category))
        const total = perMonth.reduce((a, c) => a + c, 0)
        const yb = (Number(b.amount) || 0) * 12
        const bg = i % 2 ? `#${theme.band}` : undefined
        rows.push({
          cells: [
            { v: b.category, bg },
            money(Number(b.amount) || 0, { bg: '#FFFBEB', bold: true }),
            ...perMonth.map((v) => money(v, { bg, color: v ? undefined : '#C0C4CC' })),
            money(total, { bg, bold: true }),
            money(yb, { bg }),
            money(yb - total, { bg, ...red(yb - total) }),
          ],
        })
      })
      const colTotals = MONTH_TABS.map((_, m) => spentIn(m))
      rows.push({
        height: 28,
        cells: [
          { v: 'Total', bold: true },
          money(monthlyBudget, { bold: true }),
          ...colTotals.map((v) => money(v, { bold: true })),
          money(spentYear, { bold: true }),
          money(budgetYear, { bold: true }),
          money(budgetYear - spentYear, { bold: true }),
        ].map((c) => ({ ...c, bg: `#${theme.soft}` })),
      })
      rows.push({ cells: span({ v: 'Tip: edit the yellow Monthly budget cells — every month tab and the totals above update.', italic: true, color: '#9CA3AF', size: 11 }, 8) })

      if (template.paidBy) {
        rows.push({ cells: [] }, { height: 28, cells: [{ v: 'Who paid', bold: true, size: 14 }] })
        rows.push({ height: 30, cells: head(['Paid by', '', ...MONTH_TABS, 'Year total']) })
        input.people.forEach((p) => {
          const perMonth = MONTH_TABS.map((_, m) => year[m].filter((e) => e.paid_by === p).reduce((s, e) => s + e.amount, 0))
          rows.push({
            cells: [{ v: p }, {}, ...perMonth.map((v) => money(v, { color: v ? undefined : '#C0C4CC' })), money(perMonth.reduce((a, c) => a + c, 0), { bold: true })],
          })
        })
      }
    } else {
      rows.push({ cells: [] }, { cells: [{ v: 'Monthly budget', bold: true }, money(monthlyBudget, { bg: '#FFFBEB', bold: true }), { v: '← edit this; every month uses it', italic: true, color: '#9CA3AF', size: 11, spill: true }] })
    }
  } else if (MONTH_TABS.includes(tab)) {
    const m = MONTH_TABS.indexOf(tab)
    const entries = year[m]
    const cols = ['Date', 'Category', 'Description', 'Amount', 'Payment method', ...(template.paidBy ? ['Paid by'] : [])]
    const tableW = [92, 140, 150, 86, 112, ...(template.paidBy ? [76] : [])]
    const summary = template.categories
      ? ['Spent', 'Budget', 'Left']
      : ['']
    widths = [...tableW, 16, 140, ...summary.map(() => 84)]
    const summaryHead = template.categories ? [`${MONTH_LONG[m]} so far`, 'Spent', 'Budget', 'Left'] : [`${MONTH_LONG[m]} so far`, '']
    const summaryRows = template.categories
      ? [
          ...input.budget.map((b, i) => {
            const sp = spentIn(m, b.category)
            const bg = i % 2 ? `#${theme.band}` : '#fff'
            return [{ v: b.category, bg }, money(sp, { bg }), money(Number(b.amount) || 0, { bg }), money((Number(b.amount) || 0) - sp, { bg, ...red((Number(b.amount) || 0) - sp) })]
          }),
          [{ v: 'Total', bold: true, bg: `#${theme.soft}` }, money(spentIn(m), { bold: true, bg: `#${theme.soft}` }), money(monthlyBudget, { bold: true, bg: `#${theme.soft}` }), money(monthlyBudget - spentIn(m), { bold: true, bg: `#${theme.soft}`, ...red(monthlyBudget - spentIn(m)) })],
        ]
      : [
          [{ v: 'Spent' }, money(spentIn(m), { bold: true })],
          [{ v: 'Budget' }, money(monthlyBudget, { bold: true })],
          [{ v: 'Left' }, money(monthlyBudget - spentIn(m), { bold: true, ...red(monthlyBudget - spentIn(m)) })],
        ]

    const header = [...head(cols), {}, ...head(summaryHead)]
    rows = [{ height: 30, cells: header }]
    const n = Math.max(entries.length + 4, summaryRows.length + 1)
    for (let r = 0; r < n; r++) {
      const e = entries[r]
      const bg = e && r % 2 === 0 ? `#${theme.band}` : undefined
      const left = e
        ? [
            { v: e.date, bg },
            { v: e.category, bg, className: 'xl-dropdown' },
            { v: e.description, bg },
            money(e.amount, { bg }),
            { v: e.payment_method, bg, className: 'xl-dropdown' },
            ...(template.paidBy ? [{ v: e.paid_by, bg, className: 'xl-dropdown' }] : []),
          ]
        : cols.map(() => ({}))
      const right = summaryRows[r] ?? summary.concat('').map(() => ({}))
      rows.push({ cells: [...left, {}, ...right] })
    }
  } else {
    widths = [24, 720]
    const t = (v, extra = {}) => ({ cells: [{}, { v, ...extra }] })
    rows = [
      { height: 40, ...t('Welcome to your Earmark sheet 👋', { bold: true, size: 20, color: `#${theme.primary}` }) },
      t(`There's a tab for every month of ${input.year}. Log each purchase on its month's tab — one row per purchase.`),
      t('The Overview tab adds every month together automatically: month by month, and category by category.'),
      { cells: [] },
      t('Connect it to Earmark', { bold: true, size: 15 }),
      t('1.  In Google Sheets, click Share → General access → "Anyone with the link" (Viewer).'),
      t('2.  Copy the link from your browser’s address bar (any tab is fine).'),
      t('3.  In Earmark: Expenses → Google Sheet sync → paste the link → Sync now. Earmark reads all twelve month tabs.'),
      { cells: [] },
      t('Tips', { bold: true, size: 15 }),
      t('•  Keep the tab names (Overview, Jan … Dec) and each month’s header row as they are.'),
      t('•  Change your monthly budget in the yellow cells on the Overview tab.'),
      t(`•  Your categories: ${input.categories.join(', ')}.`),
    ]
  }

  const tabs = ['Overview', ...MONTH_TABS, 'How to use']

  return (
    <div className="modal-backdrop xl-backdrop" role="dialog" aria-modal="true" aria-label={`${template.name} template preview`}>
      <div className="xl-window" style={{ '--tpl': `#${theme.primary}` }}>
        <div className="xl-titlebar">
          <div className="xl-title">
            <span className="xl-file-icon" aria-hidden>▦</span>
            earmark-{template.id}-{input.year}
            <span className="xl-badge">Preview</span>
          </div>
          <div className="xl-title-actions">
            <button type="button" className="tpl-card-btn xl-download" onClick={onDownload} disabled={downloading}>
              {downloading ? <Loader2 size={15} className="spin-icon" /> : <Download size={15} />}
              {downloading ? 'Preparing…' : 'Download'}
            </button>
            <button type="button" className="xl-close" onClick={onClose} aria-label="Close preview">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="xl-note">
          Sample numbers so you can picture it — your download starts empty. Every Overview figure is a formula that adds
          up the month tabs.
        </div>

        <SheetGrid widths={widths} rows={rows} theme={theme} />

        <div className="xl-tabs" role="tablist">
          {tabs.map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={tab === name}
              className={tab === name ? 'xl-tab active' : 'xl-tab'}
              onClick={() => setTab(name)}
              style={tab === name ? { borderTopColor: `#${name === 'Overview' ? theme.accent : theme.primary}` } : undefined}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
