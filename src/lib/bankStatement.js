/**
 * Read the transactions out of a bank or mobile money statement. Pure: bankStatementFile.js
 * opens the file, this works on its text.
 *
 * Banks lay statements out differently, so columns are only a hint. Where there's a running
 * balance it decides: the amount that turns the last balance into this one is the
 * transaction, and whether the balance rose or fell says which way the money went.
 */

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const pad = (n) => String(n).padStart(2, '0')

function iso(y, m, d) {
  const year = y < 100 ? 2000 + y : y
  const dt = new Date(Date.UTC(year, m - 1, d))
  if (year < 2000 || year > 2100 || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null
  return `${year}-${pad(m)}-${pad(d)}`
}
const monthNumber = (word) => MONTHS.indexOf(String(word).slice(0, 3).toLowerCase()) + 1

const NUMERIC_DATE = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)/
const MONTH_WORD = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*'
const DAY_MONTH_YEAR = new RegExp(`^(\\d{1,2})[\\s/-]*${MONTH_WORD}[\\s,/-]*(\\d{4}|\\d{2})(?![\\d,.])`, 'i')
const MONTH_DAY_YEAR = new RegExp(`^${MONTH_WORD}\\s+(\\d{1,2}),?\\s+(\\d{4})`, 'i')
const DAY_MONTH = new RegExp(`^(\\d{1,2})[\\s/-]*${MONTH_WORD}\\b`, 'i')

/** The date a text starts with: { date, length } or null. `end` ('YYYY-MM-DD') dates "02 Nov" without a year. */
export function readDate(text, { monthFirst = false, end = null } = {}) {
  const s = String(text ?? '').trim()
  let m = s.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})(?!\d)/)
  let date = m && iso(+m[1], +m[2], +m[3])
  if (!date && (m = s.match(NUMERIC_DATE))) date = monthFirst ? iso(+m[3], +m[1], +m[2]) : iso(+m[3], +m[2], +m[1])
  if (!date && (m = s.match(DAY_MONTH_YEAR))) date = iso(+m[3], monthNumber(m[2]), +m[1])
  if (!date && (m = s.match(MONTH_DAY_YEAR))) date = iso(+m[3], monthNumber(m[1]), +m[2])
  if (!date && end && (m = s.match(DAY_MONTH))) {
    const year = Number(end.slice(0, 4))
    date = iso(year, monthNumber(m[2]), +m[1])
    if (date && date > end) date = iso(year - 1, monthNumber(m[2]), +m[1])
  }
  return date ? { date, length: m[0].length } : null
}

/** Day first is the rule here; month first only when the dates can't be read any other way. */
function isMonthFirst(texts) {
  let dayFirst = false
  let monthFirst = false
  for (const t of texts) {
    const m = String(t ?? '').trim().match(NUMERIC_DATE)
    if (!m) continue
    if (+m[1] > 12) dayFirst = true
    if (+m[2] > 12) monthFirst = true
  }
  return monthFirst && !dayFirst
}

const MONEY = /^([(-]?)\s*(?:UGX|USH|SHS)?\.?\s*([(-]?)(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(\)?)(-?)\s*(CR|DR|C|D)?\.?$/i

/** "1,250,000.00 DR" → { value, neg, mark }, or null when it isn't an amount. */
export function readMoney(text) {
  const m = String(text ?? '').trim().replace(/^\+/, '').match(MONEY)
  if (!m) return null
  const mark = m[6] ? (/^c/i.test(m[6]) ? 'CR' : 'DR') : null
  return { value: Number(m[3].replace(/,/g, '')), neg: Boolean(m[1] || m[2] || m[5]), mark }
}

const BALANCE_LINE = /\b(?:opening|closing|available|ledger|cleared|book|current)\s+bal(?:ance)?\b|\bbal(?:ance)?\s*(?:b\/?f|c\/?f|b\/d|c\/d|brought|carried|at|as)\b|\bb\/f\b|\bc\/f\b/i
const TOTAL_LINE = /^(?:sub\s*-?\s*|grand\s+)?totals?\b/i
const IN_WORDS = /\b(?:salary|deposit|credit(?:ed)?|received|refund|reversal|interest (?:paid|earned|credit)|inward|incoming|from)\b/i

const signedBalance = (m) => (m.neg || m.mark === 'DR' ? -m.value : m.value)
const near = (a, b) => Math.abs(a - b) < 0.5

/** Pick the amount and direction of each raw row. Returns { rows, gaps }. */
function resolveRows(raw) {
  const items = raw.map((r) => {
    const known = r.monies.find((m) => m.col === 'balance')
    const balance = known || (r.columns ? null : r.monies.length > 1 ? r.monies.at(-1) : null)
    return {
      ...r,
      balance: r.balanceOnly ? signedBalance(r.monies.at(-1)) : balance ? signedBalance(balance) : null,
      options: r.balanceOnly ? [] : r.monies.filter((m) => m !== balance && m.value > 0),
    }
  })

  const fit = (item, before) => {
    if (item.balance == null || before == null) return null
    for (const m of item.options) {
      for (const amount of withFee(m, item.fee)) {
        if (near(before + amount, item.balance)) return { amount, direction: 'in' }
        if (near(before - amount, item.balance)) return { amount, direction: 'out' }
      }
    }
    return null
  }
  // Oldest first or newest first? Whichever explains more of the balances.
  const count = (step) => items.filter((it, i) => fit(it, items[i + step]?.balance)).length
  const step = count(1) > count(-1) ? 1 : -1
  const anyNegative = items.some((it) => it.options.some((m) => m.neg))

  const rows = []
  let gaps = 0
  items.forEach((it, i) => {
    if (it.balanceOnly || !it.options.length || !it.date) return
    const before = items[i + step]?.balance
    let hit = fit(it, before)
    const verified = Boolean(hit)
    if (!hit) {
      if (it.balance != null && before != null) gaps += 1
      const m = it.options.find((o) => o.col) || it.options.at(-1)
      const direction =
        m.col === 'debit' ? 'out'
          : m.col === 'credit' ? 'in'
            : it.type ? it.type
              : m.mark ? (m.mark === 'CR' ? 'in' : 'out')
                : m.neg ? 'out'
                  : anyNegative || IN_WORDS.test(it.text) ? 'in' : 'out'
      hit = { amount: m.value + (direction === 'out' ? it.fee || 0 : 0), direction }
    }
    rows.push({
      date: it.date,
      description: it.text.replace(/\s+/g, ' ').trim().slice(0, 300),
      ref: it.ref || findReference(it.text),
      amount: hit.amount,
      direction: hit.direction,
      balance: it.balance,
      verified,
    })
  })
  return { rows, gaps }
}

const withFee = (m, fee) => (fee ? [m.value + fee, m.value] : [m.value])

/** A reference worth remembering: letters with digits, or a long number that isn't a phone or card. */
function findReference(text) {
  const labelled = text.match(/\b(?:ref(?:erence)?|txn|trans(?:action)?\s*id|tid)\s*(?:no\.?|id)?\s*[:#.]?\s*([A-Z0-9]{5,})\b/i)
  if (labelled && /\d/.test(labelled[1])) return labelled[1]
  const code = text.match(/\b(?=[A-Z0-9]*\d{3})(?=[A-Z0-9]*[A-Z])[A-Z0-9]{8,}\b/)
  return code ? code[0] : ''
}

function detectCurrency(text) {
  const m = String(text).match(/\b(?:currency|ccy)\b\W{0,4}(?:code\W{0,3})?([A-Z]{3})\b/i)
  const code = m?.[1].toUpperCase()
  return code && /^(?:USD|EUR|GBP|KES|TZS|RWF|ZAR)$/.test(code) ? code : 'UGX'
}

function result(raw, text) {
  const { rows, gaps } = resolveRows(raw)
  const dates = rows.map((r) => r.date).sort()
  return { rows, gaps, currency: detectCurrency(text), start: dates[0] || null, end: dates.at(-1) || null }
}

// ── Spreadsheets and CSV ───────────────────────────────────────────────────

const isTypeHeader = (h) => /^(?:dr\s*\/\s*cr|cr\s*\/\s*dr|d\s*\/\s*c|debit\s*\/\s*credit|credit\s*\/\s*debit|dr cr|direction|(?:transaction |trans )?type)$/.test(h)

function headerColumns(cells) {
  const names = cells.map((c) => String(c ?? '').toLowerCase().replace(/[_.]+/g, ' ').replace(/\((?:ugx|ush|shs)\)|\bugx\b/g, '').replace(/\s+/g, ' ').trim())
  const find = (re, not) => names.findIndex((h) => h && re.test(h) && !(not && not.test(h)) && !isTypeHeader(h))
  const col = {
    date: find(/^(?:date|(?:transaction|trans|txn|tran|posting|posted|post|booking|entry|completion) (?:date|time)|date (?:and|&) time|date ?\/ ?time|datetime|initiation time)/),
    description: find(/description|narration|narrative|details|particulars|remarks|reason|memo/),
    debit: find(/debit|withdraw|money out|paid out|outflow|^dr$|^payments?$/),
    credit: find(/credit|deposit|money in|paid in|inflow|lodg|receipts|^cr$/, /credit card/),
    amount: find(/amount|^value$/, /debit|credit|withdraw|deposit|balance/),
    balance: find(/balance/),
    ref: find(/^ref|reference|cheque|transaction id|trans id|txn id|receipt no/),
    status: find(/^(?:transaction )?status$/),
    fee: find(/^(?:fees?|charges?|transaction fee)$/),
    from: find(/^from(?: name)?$/),
    to: find(/^to(?: name)?$/),
    type: names.findIndex(isTypeHeader),
  }
  if (col.date < 0) col.date = find(/date/)
  const money = [col.debit, col.credit, col.amount].some((i) => i >= 0)
  return col.date >= 0 && money ? col : null
}

/** @param {string[][]} matrix  rows of cells; dates may already be 'YYYY-MM-DD' */
export function parseStatementMatrix(matrix) {
  const lines = (matrix || []).map((row) => (row || []).map((c) => String(c ?? '').trim()))
  const at = lines.slice(0, 60).findIndex((row) => headerColumns(row))
  const text = lines.slice(0, at < 0 ? 60 : at).map((r) => r.join(' ')).join('\n')
  if (at < 0) return { ...result([], text), noTable: true }

  const col = headerColumns(lines[at])
  const body = lines.slice(at + 1)
  const get = (row, key) => (col[key] >= 0 ? row[col[key]] ?? '' : '')
  const monthFirst = isMonthFirst(body.map((r) => get(r, 'date')))
  const raw = []
  for (const row of body) {
    const read = readDate(get(row, 'date'), { monthFirst })
    const words = ['description', 'from', 'to'].map((k) => get(row, k)).filter(Boolean)
    const label = words.join(' ') || row.filter((c) => c && !readMoney(c) && !readDate(c)).join(' ')
    if (/fail|declin|cancel|pending|unsuccess/i.test(get(row, 'status'))) continue
    const monies = ['debit', 'credit', 'amount', 'balance']
      .map((key) => ({ ...readMoney(get(row, key)), col: key }))
      .filter((m) => m.value != null)
    if (!monies.length || TOTAL_LINE.test(label)) continue
    const balanceOnly = BALANCE_LINE.test(label) && !monies.some((m) => m.col !== 'balance' && m.value > 0)
    if (!read && !balanceOnly) continue
    const type = get(row, 'type')
    raw.push({
      date: read?.date,
      text: label,
      ref: get(row, 'ref').replace(/[^A-Za-z0-9]/g, ''),
      type: /^(?:cr?|credit|in|received?|deposit)\b/i.test(type) ? 'in' : /^(?:dr?|debit|out|payment|sent|transfer|withdrawal)\b/i.test(type) ? 'out' : null,
      fee: readMoney(get(row, 'fee'))?.value || 0,
      monies,
      columns: true,
      balanceOnly,
    })
  }
  return result(raw, text)
}

// ── PDF text ───────────────────────────────────────────────────────────────

const PDF_COLUMNS = [
  ['balance', /^balance$/i],
  ['debit', /^(?:debits?|withdrawals?|withdrawn|payments?|out|dr)$/i],
  ['credit', /^(?:credits?|deposits?|lodgements?|receipts?|in|cr)$/i],
  ['amount', /^amount$/i],
]

function pdfHeader(tokens) {
  if (!tokens.some((t) => /^date$/i.test(t.text))) return null
  const cols = []
  for (const t of tokens) {
    const name = PDF_COLUMNS.find(([, re]) => re.test(t.text.replace(/\(.*\)|[:*]/g, '')))?.[0]
    if (name && !cols.some((c) => c.name === name)) cols.push({ name, x0: t.x0, x1: t.x1 })
  }
  // "Debit Amount | Credit Amount" is two columns, not three.
  const clean = cols.some((c) => c.name === 'debit' || c.name === 'credit') ? cols.filter((c) => c.name !== 'amount') : cols
  return clean.length ? clean : null
}

const distance = (t, c) => Math.min(Math.abs(t.x1 - c.x1), Math.abs(t.x0 - c.x0), Math.abs((t.x0 + t.x1) / 2 - (c.x0 + c.x1) / 2))
const FOOTER = /^page\b|\bpage \d+ of\b|www\.|generated|customer care|toll free|regulated by|end of statement/i

/** @param {{ text: string, x0: number, x1: number }[][]} lines  words of each line, left to right, top to bottom */
export function parseStatementLines(lines) {
  const texts = lines.map((l) => l.map((t) => t.text).join(' '))
  const all = texts.join('\n')
  const monthFirst = isMonthFirst(texts)
  // The latest full date anywhere dates rows that only say "02 Nov".
  const full = []
  for (const t of texts) {
    t.split(' ').forEach((_, i, words) => {
      const d = readDate(words.slice(i, i + 3).join(' '), { monthFirst })
      if (d) full.push(d.date)
    })
  }
  const end = full.sort().at(-1) || null

  let header = null
  const raw = []
  lines.forEach((tokens, n) => {
    if (!tokens.length) return
    const text = texts[n]
    const head = pdfHeader(tokens)
    if (head) {
      header = head
      return
    }
    const hasBalance = !header || header.some((c) => c.name === 'balance')

    // The date, allowing for a line number in front of it.
    let start = 0
    let read = null
    for (; start < 2 && !read; start++) {
      if (start === 1 && !/^\d{1,4}\.?$/.test(tokens[0].text)) break
      read = readDate(tokens.slice(start).map((t) => t.text).join(' '), { monthFirst, end })
      if (read) break
    }
    let rest = tokens
    if (read) {
      let used = 0
      let k = start
      while (k < tokens.length && used < read.length) used += tokens[k++].text.length + 1
      rest = tokens.slice(k)
    }

    const monies = []
    const words = []
    for (let i = 0; i < rest.length; i++) {
      const t = rest[i]
      const money = readMoney(t.text)
      const looksLikeMoney = money && /,\d{3}|\.\d{2}/.test(t.text)
      const col = money && header ? [...header].sort((a, b) => distance(t, a) - distance(t, b))[0] : null
      // "500" is only an amount when it sits under an amount column.
      if (looksLikeMoney || (money && col && distance(t, col) < 12)) {
        const next = rest[i + 1]?.text
        if (/^(?:CR|DR)$/i.test(next || '')) {
          money.mark = next.toUpperCase()
          i += 1
        }
        monies.push({ ...money, col: col?.name })
        continue
      }
      // A second (value) date or a time isn't part of the description.
      const again = readDate(rest.slice(i, i + 3).map((x) => x.text).join(' '), { monthFirst, end: read ? end : null })
      if (again) {
        let used = 0
        while (i < rest.length && used < again.length) used += rest[i++].text.length + 1
        i -= 1
        continue
      }
      if (/^(?:\d{1,2}:\d{2}(?::\d{2})?|am|pm|-|UGX)$/i.test(t.text)) continue
      words.push(t.text)
    }
    const label = words.join(' ')

    if (monies.length && BALANCE_LINE.test(text) && monies.length < 3) {
      // Closing figures in a summary at the top would break the running balance.
      if (read || (!raw.length && /opening|b\/?f|brought/i.test(text))) raw.push({ balanceOnly: true, text: label, monies: monies.slice(-1) })
      return
    }
    if (read && monies.length && !TOTAL_LINE.test(label)) {
      // Two amounts under one heading: trust the order instead of the positions.
      const names = monies.map((m) => m.col).filter(Boolean)
      const clash = new Set(names).size < names.length
      if (clash) monies.forEach((m) => delete m.col)
      if (hasBalance && monies.length > 1 && !monies.some((m) => m.col === 'balance')) monies.at(-1).col = 'balance'
      raw.push({ date: read.date, text: label, monies, columns: Boolean(header), dateEnd: tokens[start].x1, more: 0 })
      return
    }
    // A long description that wrapped onto the next line.
    const last = raw.at(-1)
    if (!read && !monies.length && last?.date && last.more < 3 && tokens[0].x0 > last.dateEnd - 2 && !FOOTER.test(text)) {
      last.text += ` ${text}`
      last.more += 1
    } else if (last) {
      last.more = 3
    }
  })
  return result(raw, all)
}

/** Join statements, dropping lines that appear in more than one file (overlapping periods). */
export function mergeStatements(statements) {
  const seen = new Map()
  const rows = []
  statements.forEach((s, f) => {
    s.rows.forEach((r, i) => {
      // The balance pins a line down; a PDF and a CSV of the same month word it differently.
      const key = `${r.date}|${r.amount}|${r.direction}|${r.balance ?? r.description.toLowerCase()}`
      if (seen.has(key) && seen.get(key) !== f) return
      seen.set(key, f)
      rows.push({ ...r, id: `${f}-${i}` })
    })
  })
  return rows.sort((a, b) => a.date.localeCompare(b.date))
}
