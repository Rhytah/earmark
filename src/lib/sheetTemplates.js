/**
 * Styled Google Sheets templates, generated as .xlsx in the browser.
 *
 * Workbook layout (v2):
 *   Overview   — the year at a glance; every number is a formula over the month tabs
 *   Jan … Dec  — one expense table per month (+ a small "this month" summary beside it)
 *   How to use — connection steps and tips
 *   Lists      — hidden; dropdown values (categories, payment methods, people)
 *
 * Sync contract (see googleSheetSync.js):
 *   • the Overview tab contains TEMPLATE_MARKER, so sync knows to read every month tab
 *   • each month tab has its header row in row 1 (date / category / description /
 *     amount / payment method); extra columns and the summary to the right are ignored
 *   • no example rows on month tabs — they would import as real spending
 *
 * exceljs is loaded only when someone downloads a template.
 */

export const TEMPLATE_MARKER = 'earmark-template:v2'
export const MONTH_TABS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTH_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

export const SHEET_TEMPLATES = [
  {
    id: 'everyday',
    name: 'Everyday',
    tagline: 'A year overview + a tab for every month',
    description: 'Log each month on its own tab. The Overview adds it all up — month by month and category by category.',
    theme: { primary: '3D6DF2', soft: 'EEF3FF', band: 'F7F9FF', accent: '10B981', ink: '111827' },
    preview: ['#3D6DF2', '#EEF3FF'],
    categories: true,
    paidBy: false,
  },
  {
    id: 'household',
    name: 'Household',
    tagline: 'Shared spending, split by person',
    description: 'Everything in Everyday, plus a "Paid by" column and a year summary of who spent what.',
    theme: { primary: '0F9F6E', soft: 'E7F8F1', band: 'F5FCF9', accent: 'F59E0B', ink: '0B2E22' },
    preview: ['#0F9F6E', '#E7F8F1'],
    categories: true,
    paidBy: true,
  },
  {
    id: 'minimal',
    name: 'Minimal',
    tagline: 'Monthly tabs with a simple year total',
    description: 'Calm monochrome tabs for each month and an Overview with your running total. Nothing more.',
    theme: { primary: '1F2937', soft: 'F3F4F6', band: 'FAFAFA', accent: '6B7280', ink: '111827' },
    preview: ['#1F2937', '#F3F4F6'],
    categories: false,
    paidBy: false,
  },
]

const ROWS = 300 // pre-formatted expense rows per month tab
const LAST = ROWS // last data row (row 1 is the header)

const argb = (hex) => `FF${hex}`
const fill = (hex) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: argb(hex) } })
const thin = (hex) => ({ style: 'thin', color: { argb: argb(hex) } })
const font = (extra = {}) => ({ name: 'Arial', size: 10, ...extra })

function styleHeader(row, theme, from = 1, to = row.cellCount) {
  row.height = 28
  for (let c = from; c <= to; c++) {
    const cell = row.getCell(c)
    cell.font = font({ bold: true, size: 11, color: { argb: 'FFFFFFFF' } })
    cell.fill = fill(theme.primary)
    cell.alignment = {
      vertical: 'middle',
      horizontal: c === from ? 'left' : 'center',
      indent: c === from ? 1 : 0,
      wrapText: true,
    }
  }
}

function bodyCell(cell, theme, opts = {}) {
  cell.font = font({ color: { argb: argb(theme.ink) }, ...(opts.font || {}) })
  cell.border = { bottom: thin('E5E7EB') }
  if (opts.money) cell.numFmt = '#,##0'
  if (opts.fill) cell.fill = fill(opts.fill)
}

function listRanges({ categories, paymentMethods, people }) {
  return {
    categoryRange: `Lists!$A$2:$A$${Math.max(2, categories.length + 1)}`,
    paymentRange: `Lists!$B$2:$B$${Math.max(2, paymentMethods.length + 1)}`,
    peopleRange: `Lists!$C$2:$C$${Math.max(2, people.length + 1)}`,
  }
}

/** Text progress bar, e.g. "██████░░░░  60%". Spills into the empty cells to its right. */
const BAR = 12
const progressFormula = (num, den) =>
  `IF(${den}=0,"",REPT("█",MIN(${BAR},MAX(0,ROUND(${BAR}*${num}/${den},0))))&REPT("░",MAX(0,${BAR}-ROUND(${BAR}*${num}/${den},0)))&"  "&ROUND(100*${num}/${den},0)&"%")`

/* ── Overview ─────────────────────────────────────────────────────────── */

/**
 * Lays out the Overview and returns where the monthly budget lives, so the
 * month tabs can reference it.
 */
function addOverview(wb, tpl, { year, budget, people }) {
  const { theme } = tpl
  const ws = wb.addWorksheet('Overview', {
    views: [{ showGridLines: false }],
    properties: { tabColor: { argb: argb(theme.accent) } },
  })
  ws.getColumn(1).width = 24
  for (let c = 2; c <= 17; c++) ws.getColumn(c).width = c >= 3 && c <= 14 && tpl.categories ? 11 : 15

  // Title
  ws.mergeCells('A1:F1')
  ws.getCell('A1').value = `${year} at a glance`
  ws.getCell('A1').font = font({ size: 20, bold: true, color: { argb: argb(theme.primary) } })
  ws.getRow(1).height = 36
  ws.getCell('A2').value = 'Everything here adds up automatically from the month tabs. Just log spending in each month.'
  ws.getCell('A2').font = font({ italic: true, color: { argb: 'FF6B7280' } })

  // Month by month table (rows 7–19); KPI strip on row 4 references its totals.
  const MT = 6 // header row
  const firstMonthRow = MT + 1
  const totalMonthRow = firstMonthRow + 12

  // Where the monthly budget total comes from.
  let budgetCellRef
  let catFirst = null
  let catTotalRow = null
  if (tpl.categories) {
    const catHeader = totalMonthRow + 3
    catFirst = catHeader + 1
    catTotalRow = catFirst + budget.length
    budgetCellRef = `$B$${catTotalRow}`
  } else {
    budgetCellRef = `$B$${totalMonthRow + 3}`
  }

  // KPIs
  const kpis = [
    ['A4', 'Spent so far', `C${totalMonthRow}`],
    ['C4', 'Year budget', `B${totalMonthRow}`],
    ['E4', 'Left for the year', `D${totalMonthRow}`],
  ]
  ws.getRow(4).height = 34
  for (const [addr, label, ref] of kpis) {
    const labelCell = ws.getCell(addr)
    labelCell.value = label
    labelCell.font = font({ size: 9, bold: true, color: { argb: 'FF6B7280' } })
    labelCell.fill = fill(theme.soft)
    labelCell.alignment = { vertical: 'middle', indent: 1 }
    const valueCell = ws.getCell(addr).address.replace(/^([A-Z])/, (m) => String.fromCharCode(m.charCodeAt(0) + 1))
    const v = ws.getCell(valueCell)
    v.value = { formula: ref }
    v.numFmt = '#,##0'
    v.font = font({ size: 14, bold: true, color: { argb: argb(theme.primary) } })
    v.fill = fill(theme.soft)
    v.alignment = { vertical: 'middle' }
  }
  ws.addConditionalFormatting({
    ref: 'F4',
    rules: [{ type: 'cellIs', operator: 'lessThan', formulae: [0], style: { font: { color: { argb: 'FFDC2626' }, bold: true } } }],
  })

  const mh = ws.getRow(MT)
  mh.values = ['Month', 'Budget', 'Spent', 'Left', 'Running total', 'Progress']
  styleHeader(mh, theme, 1, 6)
  MONTH_TABS.forEach((tab, i) => {
    const r = firstMonthRow + i
    const row = ws.getRow(r)
    row.height = 22
    row.getCell(1).value = MONTH_LONG[i]
    row.getCell(2).value = { formula: budgetCellRef }
    row.getCell(3).value = { formula: `SUM('${tab}'!$D$2:$D$${LAST})` }
    row.getCell(4).value = { formula: `B${r}-C${r}` }
    row.getCell(5).value = { formula: `SUM($C$${firstMonthRow}:C${r})` }
    row.getCell(6).value = { formula: progressFormula(`C${r}`, `B${r}`) }
    for (let c = 1; c <= 6; c++) bodyCell(row.getCell(c), theme, { money: c >= 2 && c <= 5, fill: i % 2 ? theme.band : undefined })
    row.getCell(6).font = font({ color: { argb: argb(theme.primary) } })
  })
  const mt = ws.getRow(totalMonthRow)
  mt.values = [
    'Year total',
    { formula: `SUM(B${firstMonthRow}:B${totalMonthRow - 1})` },
    { formula: `SUM(C${firstMonthRow}:C${totalMonthRow - 1})` },
    { formula: `B${totalMonthRow}-C${totalMonthRow}` },
  ]
  for (let c = 1; c <= 6; c++) {
    const cell = mt.getCell(c)
    cell.font = font({ size: 11, bold: true })
    cell.fill = fill(theme.soft)
    if (c >= 2 && c <= 4) cell.numFmt = '#,##0'
  }
  ws.addConditionalFormatting({
    ref: `D${firstMonthRow}:D${totalMonthRow}`,
    rules: [{ type: 'cellIs', operator: 'lessThan', formulae: [0], style: { font: { color: { argb: 'FFDC2626' }, bold: true } } }],
  })

  let nextRow = totalMonthRow + 3

  if (tpl.categories) {
    // By category: monthly budget (editable) + one column per month tab.
    const title = ws.getCell(`A${nextRow - 1}`)
    title.value = 'By category'
    title.font = font({ size: 13, bold: true, color: { argb: argb(theme.ink) } })
    const ch = ws.getRow(nextRow)
    ch.values = ['Category', 'Monthly budget', ...MONTH_TABS, 'Year total', 'Year budget', 'Left']
    styleHeader(ch, theme, 1, 17)
    budget.forEach((b, i) => {
      const r = catFirst + i
      const row = ws.getRow(r)
      row.height = 22
      row.getCell(1).value = b.category
      row.getCell(2).value = Number(b.amount) || 0
      MONTH_TABS.forEach((tab, m) => {
        row.getCell(3 + m).value = {
          formula: `SUMIFS('${tab}'!$D$2:$D$${LAST},'${tab}'!$B$2:$B$${LAST},$A${r})`,
        }
      })
      row.getCell(15).value = { formula: `SUM(C${r}:N${r})` }
      row.getCell(16).value = { formula: `B${r}*12` }
      row.getCell(17).value = { formula: `P${r}-O${r}` }
      for (let c = 1; c <= 17; c++) bodyCell(row.getCell(c), theme, { money: c >= 2, fill: i % 2 ? theme.band : undefined })
      // The budget column is the one place to type: make it look editable.
      row.getCell(2).fill = fill('FFFBEB')
      row.getCell(2).font = font({ bold: true, color: { argb: argb(theme.ink) } })
    })
    const tr = ws.getRow(catTotalRow)
    tr.getCell(1).value = 'Total'
    for (let c = 2; c <= 17; c++) {
      const col = String.fromCharCode(64 + c)
      tr.getCell(c).value = { formula: `SUM(${col}${catFirst}:${col}${catTotalRow - 1})` }
    }
    for (let c = 1; c <= 17; c++) {
      const cell = tr.getCell(c)
      cell.font = font({ size: 11, bold: true })
      cell.fill = fill(theme.soft)
      if (c >= 2) cell.numFmt = '#,##0'
    }
    ws.addConditionalFormatting({
      ref: `Q${catFirst}:Q${catTotalRow}`,
      rules: [{ type: 'cellIs', operator: 'lessThan', formulae: [0], style: { font: { color: { argb: 'FFDC2626' }, bold: true } } }],
    })
    const note = ws.getCell(`A${catTotalRow + 1}`)
    note.value = 'Tip: edit the yellow Monthly budget cells — every month tab and the totals above update.'
    note.font = font({ size: 9, italic: true, color: { argb: 'FF9CA3AF' } })
    nextRow = catTotalRow + 4

    if (tpl.paidBy) {
      const t = ws.getCell(`A${nextRow - 1}`)
      t.value = 'Who paid'
      t.font = font({ size: 13, bold: true, color: { argb: argb(theme.ink) } })
      const ph = ws.getRow(nextRow)
      ph.values = ['Paid by', '', ...MONTH_TABS, 'Year total']
      styleHeader(ph, theme, 1, 15)
      people.forEach((_, i) => {
        const r = nextRow + 1 + i
        const row = ws.getRow(r)
        row.getCell(1).value = { formula: `Lists!C${i + 2}` }
        MONTH_TABS.forEach((tab, m) => {
          row.getCell(3 + m).value = {
            formula: `SUMIFS('${tab}'!$D$2:$D$${LAST},'${tab}'!$F$2:$F$${LAST},$A${r})`,
          }
        })
        row.getCell(15).value = { formula: `SUM(C${r}:N${r})` }
        for (let c = 1; c <= 15; c++) bodyCell(row.getCell(c), theme, { money: c >= 3 })
      })
      nextRow += people.length + 4
    }
  } else {
    // Minimal: one editable monthly budget cell that every month uses.
    const r = totalMonthRow + 3
    ws.getCell(`A${r}`).value = 'Monthly budget'
    ws.getCell(`A${r}`).font = font({ bold: true })
    const b = ws.getCell(`B${r}`)
    b.value = budget.reduce((s, x) => s + (Number(x.amount) || 0), 0)
    b.numFmt = '#,##0'
    b.fill = fill('FFFBEB')
    b.font = font({ bold: true })
    ws.getCell(`C${r}`).value = '← edit this; every month uses it'
    ws.getCell(`C${r}`).font = font({ size: 9, italic: true, color: { argb: 'FF9CA3AF' } })
    nextRow = r + 3
  }

  // Marker for Earmark's sync (column A stays text-only on purpose).
  const marker = ws.getCell(`A${nextRow}`)
  marker.value = `Made with Earmark · ${TEMPLATE_MARKER}`
  marker.font = font({ size: 8, color: { argb: 'FFC0C4CC' } })

  return { budgetCellRef, catFirst, catCount: budget.length }
}

/* ── Month tabs ───────────────────────────────────────────────────────── */

function addMonthSheet(wb, tpl, { tab, monthIndex, year, ranges, overview, budget }) {
  const { theme } = tpl
  const ws = wb.addWorksheet(tab, {
    views: [{ state: 'frozen', ySplit: 1, showGridLines: false }],
    properties: { tabColor: { argb: argb(theme.primary) } },
  })

  const cols = [
    { key: 'date', header: 'Date', width: 13 },
    { key: 'category', header: 'Category', width: 22 },
    { key: 'description', header: 'Description', width: 32 },
    { key: 'amount', header: 'Amount', width: 14 },
    { key: 'payment_method', header: 'Payment method', width: 18 },
  ]
  if (tpl.paidBy) cols.push({ key: 'paid_by', header: 'Paid by', width: 13 })
  ws.columns = cols
  const last = cols.length
  const lastCol = String.fromCharCode(64 + last)
  styleHeader(ws.getRow(1), theme, 1, last)

  ws.getColumn('date').numFmt = 'yyyy-mm-dd'
  ws.getColumn('amount').numFmt = '#,##0'
  for (let r = 2; r <= LAST; r++) {
    const row = ws.getRow(r)
    row.height = 21
    for (let c = 1; c <= last; c++) bodyCell(row.getCell(c), theme)
    row.getCell(4).numFmt = '#,##0'
    row.getCell(1).numFmt = 'yyyy-mm-dd'
  }

  const start = new Date(Date.UTC(year, monthIndex, 1))
  const end = new Date(Date.UTC(year, monthIndex + 1, 0))
  ws.dataValidations.add(`A2:A${LAST}`, {
    type: 'date',
    operator: 'between',
    allowBlank: true,
    formulae: [start, end],
    showErrorMessage: true,
    errorStyle: 'warning',
    errorTitle: `${MONTH_LONG[monthIndex]} tab`,
    error: `This tab is for ${MONTH_LONG[monthIndex]} ${year}. Use a date in that month, or log it on the right month's tab.`,
  })
  ws.dataValidations.add(`B2:B${LAST}`, {
    type: 'list', allowBlank: true, formulae: [ranges.categoryRange],
    showErrorMessage: true, errorStyle: 'warning', errorTitle: 'Category',
    error: 'Pick one of your Earmark budget categories so it lands in the right place.',
  })
  ws.dataValidations.add(`D2:D${LAST}`, {
    type: 'decimal', operator: 'greaterThan', allowBlank: true, formulae: [0],
    showErrorMessage: true, errorTitle: 'Amount', error: 'Enter an amount above 0 (numbers only).',
  })
  ws.dataValidations.add(`E2:E${LAST}`, {
    type: 'list', allowBlank: true, formulae: [ranges.paymentRange],
    showErrorMessage: true, errorStyle: 'warning', errorTitle: 'Payment method',
    error: 'Pick a payment method from the list.',
  })
  if (tpl.paidBy) {
    ws.dataValidations.add(`F2:F${LAST}`, {
      type: 'list', allowBlank: true, formulae: [ranges.peopleRange],
      showErrorMessage: true, errorStyle: 'warning', errorTitle: 'Paid by',
      error: 'Pick who paid — edit the names on the Lists tab.',
    })
  }
  ws.addConditionalFormatting({
    ref: `A2:${lastCol}${LAST}`,
    rules: [{
      type: 'expression',
      formulae: ['AND($A2<>"",MOD(ROW(),2)=0)'],
      style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: argb(theme.band) } } },
    }],
  })

  // "This month" summary to the right (sync ignores these columns).
  const s = last + 2 // leave one spacer column
  ws.getColumn(s - 1).width = 3
  ws.getColumn(s).width = 22
  for (let c = s + 1; c <= s + 3; c++) ws.getColumn(c).width = 13
  const L = (offset) => String.fromCharCode(64 + s + offset)
  const sh = ws.getRow(1)
  sh.getCell(s).value = `${MONTH_LONG[monthIndex]} so far`
  if (tpl.categories) {
    sh.getCell(s + 1).value = 'Spent'
    sh.getCell(s + 2).value = 'Budget'
    sh.getCell(s + 3).value = 'Left'
    styleHeader(sh, theme, s, s + 3)
    budget.forEach((b, i) => {
      const r = 2 + i
      const row = ws.getRow(r)
      row.getCell(s).value = b.category
      row.getCell(s + 1).value = { formula: `SUMIFS($D$2:$D$${LAST},$B$2:$B$${LAST},${L(0)}${r})` }
      row.getCell(s + 2).value = { formula: `Overview!$B$${overview.catFirst + i}` }
      row.getCell(s + 3).value = { formula: `${L(2)}${r}-${L(1)}${r}` }
      for (let c = s; c <= s + 3; c++) {
        row.getCell(c).fill = fill(i % 2 ? theme.band : 'FFFFFF')
        if (c > s) row.getCell(c).numFmt = '#,##0'
      }
    })
    const t = 2 + budget.length
    const tr = ws.getRow(t)
    tr.getCell(s).value = 'Total'
    tr.getCell(s + 1).value = { formula: `SUM(${L(1)}2:${L(1)}${t - 1})` }
    tr.getCell(s + 2).value = { formula: `SUM(${L(2)}2:${L(2)}${t - 1})` }
    tr.getCell(s + 3).value = { formula: `${L(2)}${t}-${L(1)}${t}` }
    for (let c = s; c <= s + 3; c++) {
      tr.getCell(c).font = font({ bold: true })
      tr.getCell(c).fill = fill(theme.soft)
      if (c > s) tr.getCell(c).numFmt = '#,##0'
    }
    ws.addConditionalFormatting({
      ref: `${L(3)}2:${L(3)}${t}`,
      rules: [{ type: 'cellIs', operator: 'lessThan', formulae: [0], style: { font: { color: { argb: 'FFDC2626' }, bold: true } } }],
    })
  } else {
    styleHeader(sh, theme, s, s + 1)
    const items = [
      ['Spent', { formula: `SUM($D$2:$D$${LAST})` }],
      ['Budget', { formula: `Overview!${overview.budgetCellRef}` }],
      ['Left', { formula: `${L(1)}3-${L(1)}2` }],
    ]
    items.forEach(([label, value], i) => {
      const row = ws.getRow(2 + i)
      row.getCell(s).value = label
      row.getCell(s + 1).value = value
      row.getCell(s + 1).numFmt = '#,##0'
      row.getCell(s + 1).font = font({ bold: true })
    })
  }
}

/* ── Guide + lists ────────────────────────────────────────────────────── */

function addGuideSheet(wb, tpl, { categories, year }) {
  const { theme } = tpl
  const ws = wb.addWorksheet('How to use', { views: [{ showGridLines: false }] })
  ws.columns = [{ width: 4 }, { width: 96 }]
  const lines = [
    ['title', 'Welcome to your Earmark sheet 👋'],
    ['text', `There's a tab for every month of ${year}. Log each purchase on its month's tab — one row per purchase.`],
    ['text', 'The Overview tab adds every month together automatically: month by month, and category by category.'],
    ['gap'],
    ['head', 'Connect it to Earmark'],
    ['step', '1.  In Google Sheets, click Share → General access → "Anyone with the link" (Viewer).'],
    ['step', '2.  Copy the link from your browser’s address bar (any tab is fine).'],
    ['step', '3.  In Earmark: Expenses → Google Sheet sync → paste the link → Sync now. Earmark reads all twelve month tabs.'],
    ['gap'],
    ['head', 'Tips'],
    ['step', '•  Keep the tab names (Overview, Jan … Dec) and each month’s header row as they are.'],
    ['step', '•  Change your monthly budget in the yellow cells on the Overview tab.'],
    ['step', '•  Use the dropdowns for Category and Payment method — they match your Earmark settings.'],
    ['step', `•  Your categories: ${categories.join(', ')}.`],
    ['step', '•  New year? Download a fresh template from Earmark and link the new sheet.'],
    ['gap'],
    ['head', 'Example rows (type yours on a month tab)'],
    ['example', `${year}-11-25   ·   ${categories[0] || 'Groceries'}   ·   Weekly shop   ·   142,000   ·   Mobile money`],
    ['example', `${year}-11-24   ·   ${categories[2] || categories[0] || 'Transport'}   ·   Boda ride home   ·   8,000   ·   Cash`],
  ]
  lines.forEach(([kind, text], i) => {
    const r = i + 1
    const cell = ws.getCell(`B${r}`)
    if (kind === 'gap') return
    cell.value = text
    if (kind === 'title') {
      cell.font = font({ size: 18, bold: true, color: { argb: argb(theme.primary) } })
      ws.getRow(r).height = 34
    } else if (kind === 'head') {
      cell.font = font({ size: 12, bold: true, color: { argb: argb(theme.ink) } })
      ws.getRow(r).height = 24
    } else if (kind === 'example') {
      cell.font = { name: 'Courier New', size: 10, color: { argb: 'FF374151' } }
      cell.fill = fill(theme.soft)
    } else {
      cell.font = font({ color: { argb: 'FF374151' } })
      cell.alignment = { wrapText: true, vertical: 'top' }
    }
  })
}

function addListsSheet(wb, { categories, paymentMethods, people }) {
  const ws = wb.addWorksheet('Lists', { state: 'hidden' })
  ws.getCell('A1').value = 'Categories'
  ws.getCell('B1').value = 'Payment methods'
  ws.getCell('C1').value = 'People'
  categories.forEach((c, i) => (ws.getCell(`A${i + 2}`).value = c))
  paymentMethods.forEach((p, i) => (ws.getCell(`B${i + 2}`).value = p))
  people.forEach((p, i) => (ws.getCell(`C${i + 2}`).value = p))
}

/* ── Public API ───────────────────────────────────────────────────────── */

export function templateInputs(settings) {
  const budget = (settings?.budget || []).filter((b) => b?.category)
  const lines = budget.length
    ? budget
    : ['Groceries', 'Housing & utilities', 'Transport'].map((category) => ({ category, amount: 0 }))
  return {
    year: new Date().getFullYear(),
    budget: lines,
    categories: lines.map((b) => b.category),
    paymentMethods: settings?.payment_methods?.length ? settings.payment_methods : ['Card', 'Cash', 'Mobile money'],
    people: ['Me', 'Partner'],
  }
}

/**
 * Build a template personalised with the user's categories, payment methods and budget.
 * @returns {Promise<Blob>}
 */
export async function buildSheetTemplate(templateId, settings) {
  const tpl = SHEET_TEMPLATES.find((t) => t.id === templateId) ?? SHEET_TEMPLATES[0]
  const { default: ExcelJS } = await import('exceljs')
  const input = templateInputs(settings)

  const wb = new ExcelJS.Workbook()
  wb.creator = 'Earmark'
  wb.created = new Date()

  // Tab order: Overview, Jan … Dec, How to use, Lists (hidden).
  const overview = addOverview(wb, tpl, input)
  const ranges = listRanges(input)
  MONTH_TABS.forEach((tab, monthIndex) =>
    addMonthSheet(wb, tpl, { tab, monthIndex, year: input.year, ranges, overview, budget: input.budget }),
  )
  addGuideSheet(wb, tpl, input)
  addListsSheet(wb, input)

  // Open on the current month's tab, where people will type first.
  wb.views = [{ activeTab: 1 + new Date().getMonth() }]

  const buffer = await wb.xlsx.writeBuffer()
  return new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}

export async function downloadSheetTemplate(templateId, settings) {
  const blob = await buildSheetTemplate(templateId, settings)
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `earmark-${templateId}-${new Date().getFullYear()}.xlsx`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
