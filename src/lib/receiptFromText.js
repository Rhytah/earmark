/**
 * Pull expense fields out of receipt text with plain rules, no AI.
 * The text comes from a text PDF (readany) or from reading a photo on the phone (OCR),
 * so it tolerates OCR slips like T0TAL, "45 000" and "45,000/=".
 */

function matchFromList(raw, options, fallback) {
  const x = String(raw ?? '').trim()
  if (!x) return fallback
  const exact = options.find((o) => o === x)
  if (exact) return exact
  const lower = options.find((o) => o.toLowerCase() === x.toLowerCase())
  if (lower) return lower
  const lowerX = x.toLowerCase()
  for (const o of options) {
    const ol = o.toLowerCase()
    if (lowerX.includes(ol) || ol.includes(lowerX)) return o
  }
  return fallback
}

function toLines(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/^#+\s*/, '').replace(/\|/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((l) => l && !/^<!--/.test(l))
}

// ---------- amounts ----------

const DATE_RE = /\b\d{1,4}[/.-]\d{1,2}[/.-]\d{2,4}\b|\b\d{1,2}[-\s][A-Za-z]{3,9}[-\s]\d{2,4}\b/g
const TIME_RE = /\b\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?/gi
const PHONE_RE = /(?:\+?256|\b0)[\s-]?[37]\d{2}[\s-]?\d{3}[\s-]?\d{3}\b/g

/** Money values on one line, left to right. Ignores dates, times, phone numbers and long IDs. */
export function amountsIn(line) {
  const s = String(line || '').replace(DATE_RE, ' ').replace(TIME_RE, ' ').replace(PHONE_RE, ' ')
  const out = []
  const re = /(\d{1,3}(?:[,\s]\d{3})+|\d+)(?:\.(\d{1,2}))?(?![\d,])/g
  for (const m of s.matchAll(re)) {
    const whole = m[1]
    const digits = whole.replace(/[,\s]/g, '')
    // Long digit runs with no separators are IDs, TINs or receipt numbers, not money.
    if (!/[,\s]/.test(whole) && digits.length > 7) continue
    const n = Number(digits) + (m[2] ? Number(`0.${m[2]}`) : 0)
    if (Number.isFinite(n) && n > 0) out.push(n)
  }
  return out
}

const TOTAL = String.raw`t[o0]t[a@4]l`
// Most specific first: the first rule that finds a number wins.
const TOTAL_RULES = [
  new RegExp(String.raw`grand\s*${TOTAL}`, 'i'),
  /gross\s*amount/i, // URA EFRIS receipts: gross = what you paid, net = before tax
  new RegExp(String.raw`${TOTAL}\s*(?:amount|amt|due|payable|ugx|ushs?|shs?|incl)`, 'i'),
  /amount\s*(?:due|payable|to\s*pay)|balance\s*due|net\s*payable|to\s*pay\b/i,
  new RegExp(String.raw`(?:^|[^a-z])${TOTAL}(?![a-z])`, 'i'),
  /amount\s*paid|total\s*paid|paid\s*amount/i,
  /^(?:amount|amt)\b/i, // fuel pumps and small shops: "Amount UGX 55,966"
]
// Lines that mention "total" but aren't the bill total, or numbers that are never the total.
const NOT_TOTAL_RE = new RegExp(
  String.raw`sub\s*-?\s*${TOTAL}|${TOTAL}\s*(?:tax|vat|items?|qty|quantity|disc|saving|excl|before)|` +
    String.raw`\b(?:change|tendered|discount|points|qty|tin|tel|phone|fdn|fiscal|verification|device|serial|receipt\s*no|invoice\s*no)\b`,
  'i',
)
// "VAT 18% 6,864" is not the total, but "TOTAL INCL. VAT 45,000" is.
const notTotal = (line) => NOT_TOTAL_RE.test(line) || (/\b(?:vat|tax)\b/i.test(line) && !/\bincl/i.test(line))
// Cash handed over and loyalty balances are often bigger than the bill.
const notFallback = (line) => notTotal(line) || /\b(?:cash|balance|paid|card|momo)\b/i.test(line)

function totalFromRules(lines) {
  for (const rule of TOTAL_RULES) {
    const found = []
    lines.forEach((line, i) => {
      if (!rule.test(line) || notTotal(line)) return
      let nums = amountsIn(line)
      // OCR often puts the number on the next row ("TOTAL" / "45,000").
      for (let k = 1; !nums.length && k <= 2 && lines[i + k]; k += 1) {
        if (/[a-z]{3}/i.test(lines[i + k].replace(/ugx|ushs?|shs?/gi, ''))) break
        nums = amountsIn(lines[i + k])
      }
      const n = nums[nums.length - 1]
      if (n >= 50) found.push(n)
    })
    if (found.length) return Math.max(...found)
  }
  return null
}

function findAmount(lines) {
  const ruled = totalFromRules(lines)
  if (ruled != null) return { amount: ruled, sure: true }

  // No total line: take the biggest money-looking number that isn't change, tax or an ID.
  const candidates = []
  for (const line of lines) {
    if (notFallback(line)) continue
    for (const n of amountsIn(line)) if (n >= 100) candidates.push(n)
  }
  return candidates.length ? { amount: Math.max(...candidates), sure: false } : { amount: null, sure: false }
}

// ---------- date ----------

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

function isoDate(y, m, d) {
  let year = Number(y)
  if (year < 100) year += 2000
  const month = Number(m)
  const day = Number(d)
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCDate() !== day) return null
  // Receipts are recent: nothing in the future, nothing from long ago.
  const now = Date.now()
  if (date.getTime() > now + 2 * 86400000 || year < new Date().getFullYear() - 5) return null
  return date.toISOString().slice(0, 10)
}

function datesIn(line) {
  const out = []
  for (const m of line.matchAll(/\b(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})\b/g)) out.push(isoDate(m[1], m[2], m[3]))
  // Day first (as in Uganda), unless that's impossible.
  for (const m of line.matchAll(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/g)) {
    out.push(isoDate(m[3], m[2], m[1]) || isoDate(m[3], m[1], m[2]))
  }
  for (const m of line.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]{3,9})[\s,-]+(\d{4}|\d{2})\b/g)) {
    const mi = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase())
    if (mi >= 0) out.push(isoDate(m[3], mi + 1, m[1]))
  }
  for (const m of line.matchAll(/\b([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})\b/g)) {
    const mi = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase())
    if (mi >= 0) out.push(isoDate(m[3], mi + 1, m[2]))
  }
  return out.filter(Boolean)
}

function findDate(lines) {
  // Prefer a line labelled Date; otherwise the first date on the receipt.
  const labelled = lines.filter((l) => /\bdate\b/i.test(l)).flatMap(datesIn)
  if (labelled.length) return labelled[0]
  return lines.flatMap(datesIn)[0] || null
}

// ---------- merchant ----------

const NOT_MERCHANT =
  /\b(receipt|invoice|tax|vat|tin|tel|phone|fax|email|www\.|http|welcome|thank|date|time|cashier|till|p\.?\s*o\.?\s*box|plot|street|road|efris|ura|copy|customer|served|order|table|mobile|reprint)\b|@/i

function tidyName(line) {
  const s = line.replace(/[*=_~]+/g, ' ').replace(/\s+/g, ' ').trim()
  // SHOUTING RECEIPT HEADERS → Title Case
  if (s === s.toUpperCase() && /[A-Z]{3}/.test(s)) {
    return s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase()).replace(/\b(Ltd|Llc|Plc)\b/g, (w) => w.toUpperCase())
  }
  return s
}

function findMerchant(lines) {
  for (const line of lines.slice(0, 8)) {
    const letters = line.replace(/[^A-Za-z]/g, '')
    if (letters.length < 3 || letters.length < line.replace(/\s/g, '').length / 2) continue
    if (NOT_MERCHANT.test(line)) continue
    if (new RegExp(String.raw`^(${TOTAL}|sub|amount|qty|item)`, 'i').test(line)) continue
    if (line.length > 60) continue
    return tidyName(line)
  }
  return 'Receipt purchase'
}

// ---------- payment method & category ----------

function findPaymentMethod(text, paymentMethods) {
  const lower = String(text || '').toLowerCase()
  for (const method of paymentMethods || []) {
    if (lower.includes(String(method).toLowerCase())) return method
  }
  if (/\b(momo|mobile\s*money|mtn|airtel\s*money)\b/i.test(lower)) {
    return matchFromList('Mobile money', paymentMethods, paymentMethods?.[0] || 'Mobile money')
  }
  if (/\b(card|visa|mastercard|debit|credit|pos)\b/i.test(lower)) {
    return matchFromList('Card', paymentMethods, paymentMethods?.[0] || 'Card')
  }
  if (/\bcash\b/i.test(lower)) {
    return matchFromList('Cash', paymentMethods, paymentMethods?.[0] || 'Cash')
  }
  return paymentMethods?.[0] || 'Card'
}

const CATEGORY_HINTS = [
  [/supermarket|grocer|shoprite|carrefour|capital\s*shoppers|quality\s*super|mega\s*standard|uchumi|nakumatt|kenjoy|game\s*stores|mini\s*mart|food\s*store|butcher|market/i, 'Groceries'],
  [/fuel|petrol|diesel|unleaded|stabex|totalenergies|shell|vivo|rubis|hass|city\s*oil|gaz|safeboda|uber|bolt|faras|taxi|boda|parking|bus\s*ticket/i, 'Transport'],
  [/restaurant|cafe|caf[eé]|coffee|java|kfc|pizza|chicken|grill|bar\b|lounge|bistro|bakery|dining|lunch|dinner|breakfast/i, 'Dining & misc'],
  [/gym|fitness|workout|yoga/i, 'Gym'],
  [/netflix|spotify|showmax|dstv|gotv|startimes|subscription|airtime|data\s*bundle|internet|wifi/i, 'Subscriptions'],
  [/umeme|yaka|nwsc|water\s*bill|electric|utility|rent\b|housing/i, 'Housing & utilities'],
]

function findCategory(text, categories) {
  const lower = String(text || '').toLowerCase()
  for (const [re, name] of CATEGORY_HINTS) {
    if (re.test(lower)) return matchFromList(name, categories, categories?.[0] || name)
  }
  for (const cat of categories || []) {
    if (cat.length > 3 && lower.includes(String(cat).toLowerCase())) return cat
  }
  return categories?.[0] || ''
}

const SOURCE_NOTE = {
  pdf: 'Read from the PDF on this device.',
  photo: 'Read from the photo on this device.',
}

/**
 * Parse expense fields from receipt text.
 * source: 'pdf' | 'photo' (only changes the note shown to the user).
 */
export function expenseFromDocumentText(markdown, { categories = [], paymentMethods = [], source = 'pdf' } = {}) {
  const text = String(markdown || '').trim()
  if (!text) {
    return { expense: {}, confidence: 'low', notes: 'No readable text found.', amountFound: false }
  }

  const lines = toLines(text)
  const { amount, sure } = findAmount(lines)
  const date = findDate(lines)

  const checks = []
  if (amount == null) checks.push("couldn't find the total")
  else if (!sure) checks.push('no "Total" line, so the biggest amount was used')
  if (!date) checks.push("couldn't find the date, so it's set to today")

  const base = SOURCE_NOTE[source] || SOURCE_NOTE.pdf
  return {
    expense: {
      date: date || new Date().toISOString().slice(0, 10),
      amount: amount ?? '',
      description: findMerchant(lines),
      category: findCategory(text, categories),
      payment_method: findPaymentMethod(text, paymentMethods),
      currency: 'UGX',
    },
    confidence: amount != null && sure && date ? 'medium' : 'low',
    notes: checks.length ? `${base} Check it: ${checks.join('; ')}.` : `${base} Check the details before saving.`,
    amountFound: amount != null,
  }
}
