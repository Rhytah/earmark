import { inferLedgerCategory } from './ledgerPaste'

/**
 * Turn pasted mobile-money / bank SMS (MTN MoMo, Airtel Money, bank alerts) into
 * reviewable transactions. Everything runs in the browser; nothing is sent anywhere.
 *
 * Each result: { kind: 'expense' | 'income' | 'transfer' | 'skip', amount, fee, date,
 * dateGuessed, counterparty, reason, ref, provider, label, raw, skipReason }
 */

const MONTHS = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
}

const CURRENCY = '(?:UGX|USH|UShs?|Shs?|KES|KSh|TZS|RWF)'
// "UGX 50,000" | "UGX50000.00" | "50,000 UGX" | "50,000/="
const MONEY_RE = new RegExp(
  `${CURRENCY}\\.?\\s*(\\d[\\d,]*(?:\\.\\d{1,2})?)|(\\d[\\d,]*(?:\\.\\d{1,2})?)\\s*(?:${CURRENCY}\\b|/=)`,
  'gi',
)

/** Words that, right before an amount, mean it is not the transaction amount. */
const NOT_MAIN_AMOUNT = /(fee|fees|charge|charges|charged|tax|levy|excise|commission|balance|bal|avail(?:able)?|limit)\W*(?:is|of|was|:)?\W*$/i

const STARTERS = [
  /^Y'?ello\b/i,
  /^You have (?:received|sent|paid|withdrawn|bought|deposited|transferred)/i,
  /^(?:Payment|Cash|Deposit|Withdrawal|Transaction|Transfer)s?\b.{0,40}\b(?:of|successful|received|confirmed)/i,
  /^(?:Dear|Hello)\s+(?:customer|client|\w+),/i,
  /^(?:TID|Trans(?:action)?\s*ID|Ref)\s*[:.]/i,
  /^(?:Your|A)\s+(?:account|a\/c|acct)\b/i,
  /^\[?\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/,
]

function toNumber(s) {
  const n = Number(String(s).replace(/,/g, ''))
  return Number.isFinite(n) && n > 0 ? n : null
}

function pad(n) {
  return String(n).padStart(2, '0')
}

function fullYear(y) {
  const n = Number(y)
  return n < 100 ? 2000 + n : n
}

function validIso(y, m, d) {
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2000 && y <= 2100)) return null
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCMonth() !== m - 1) return null
  return `${y}-${pad(m)}-${pad(d)}`
}

/** Dates in East African SMS are day-first; ISO and month-name forms are handled too. */
export function findSmsDate(text) {
  const s = String(text || '')
  let m = s.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/)
  if (m) return validIso(Number(m[1]), Number(m[2]), Number(m[3]))

  m = s.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/)
  if (m) {
    const a = Number(m[1])
    const b = Number(m[2])
    const y = fullYear(m[3])
    // Day first unless that is impossible.
    return validIso(y, b, a) || validIso(y, a, b)
  }

  m = s.match(/\b(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]{3,9})[\s,-]+(\d{2,4})\b/)
  if (m && monthNum(m[2])) return validIso(fullYear(m[3]), monthNum(m[2]), Number(m[1]))

  m = s.match(/\b([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})\b/)
  if (m && monthNum(m[1])) return validIso(Number(m[3]), monthNum(m[1]), Number(m[2]))
  return null
}

function monthNum(word) {
  const w = String(word || '').toLowerCase()
  return MONTHS[w.slice(0, 4)] ?? MONTHS[w.slice(0, 3)] ?? null
}

function moneyMatches(text) {
  const out = []
  for (const m of String(text).matchAll(MONEY_RE)) {
    const value = toNumber(m[1] ?? m[2])
    if (value == null) continue
    const before = text.slice(Math.max(0, m.index - 30), m.index)
    out.push({ value, index: m.index, before })
  }
  return out
}

function findMainAmount(text) {
  const all = moneyMatches(text)
  const main = all.find((x) => !NOT_MAIN_AMOUNT.test(x.before))
  return main?.value ?? null
}

function findFee(text) {
  let total = 0
  for (const x of moneyMatches(text)) {
    if (/(fee|fees|charge|charges|charged|tax|levy|excise|commission)\W*(?:is|of|was|:)?\W*$/i.test(x.before)) {
      total += x.value
    }
  }
  // "Fee: 500" with no currency
  if (!total) {
    const m = text.match(/\b(?:fee|charges?)\s*(?:is|of|was)?\s*[:=]?\s*(\d[\d,]*(?:\.\d{1,2})?)\b/i)
    if (m) total = toNumber(m[1]) ?? 0
  }
  return total
}

function findRef(text) {
  const m = text.match(
    /\b(?:Financial\s+Transaction\s+Id|Transaction\s+(?:Id|ID|No\.?|Ref(?:erence)?)|Trans(?:action)?\.?\s*ID|TxnId|TID|Txn|Ref(?:erence)?(?:\s*No\.?)?|ID)\s*[:#.]?\s*([A-Z0-9][A-Z0-9.-]{4,})/i,
  )
  return m ? m[1].replace(/[.-]+$/, '') : ''
}

function cleanName(s) {
  return String(s || '')
    .replace(/\(?\+?\d[\d\s-]{6,}\)?/g, '') // phone numbers
    .replace(/\s{2,}/g, ' ')
    .replace(/[\s,.:;-]+$/, '')
    .trim()
}

const NAME_STOP = '(?=\\s*(?:\\(|,|\\.|;|\\bon\\b|\\bat\\b|\\bwith\\b|\\bvia\\b|\\breason\\b|\\bref\\b|\\bfee\\b|\\btid\\b|\\btrans|\\bid\\b|\\bnew\\b|\\byour\\b|\\bbal|\\d{6,}|$))'

function findCounterparty(text, direction) {
  const word = direction === 'in' ? 'from' : '(?:to|at|for)'
  const re = new RegExp(`\\b${word}\\s+(?:the\\s+)?(?:agent\\s+)?([A-Za-z&'@*][A-Za-z0-9&'@*. -]{1,60}?)${NAME_STOP}`, 'i')
  const m = text.match(re)
  const name = cleanName(m?.[1])
  if (!name || /^(your|account|a\/c|mobile money|momo|wallet)$/i.test(name)) return ''
  return name
}

function findReason(text) {
  const m = text.match(/\b(?:Reason|Message|Narration|Description|Memo|Note)\s*[:-]\s*([^.\n]{1,80})/i)
  return m ? m[1].trim() : ''
}

function detectProvider(text) {
  if (/\bairtel\b/i.test(text)) return 'Airtel Money'
  if (/\b(mtn|momo|y'?ello|mobile money)\b/i.test(text)) return 'MTN MoMo'
  if (/\b(bank|a\/c|acct|account\s+\S*\d)/i.test(text)) return 'Bank'
  return ''
}

const SKIP_RULES = [
  [/\b(otp|one[- ]time (?:pin|password)|verification code|security code)\b/i, 'Code / OTP'],
  [/\b(failed|unsuccessful|declined|insufficient|could not be (?:completed|processed)|not successful)\b/i, 'Failed transaction'],
  [/\b(reversed|reversal|has been cancelled|refund pending)\b/i, 'Reversal'],
  [/\bbalance (?:is|enquiry|inquiry)\b/i, 'Balance check'],
  [/\b(dial|win|promo|offer|bonus points|bundle offer|congratulations)\b(?!.*\b(sent|received|paid)\b)/i, 'Promotion'],
]

/** Classify one message. Order matters: specific phrases first. */
function classify(text) {
  const t = text
  // Money arriving
  if (/\bcash\s*deposit|\bdeposit(?:ed)?\b.{0,40}\b(to|into|in)\s+(your|a\/c|acct|account)|\byou have deposited\b|\bdeposit of\b/i.test(t)) {
    return { kind: 'income', direction: 'in', label: 'Cash deposit' }
  }
  if (/\b(you have received|received|has sent you|credited|credit(?:ed)? to|incoming)\b/i.test(t) && !/\b(you have sent|debited)\b/i.test(t)) {
    return { kind: 'income', direction: 'in', label: 'Money received' }
  }
  // Moving own money to cash
  if (/\b(withdraw(?:n|al)?|cash ?out|atm)\b/i.test(t)) {
    return { kind: 'transfer', direction: 'from', label: 'Cash withdrawal' }
  }
  // Money leaving
  if (/\b(airtime|data bundle|internet bundle)\b/i.test(t)) {
    return { kind: 'expense', direction: 'out', label: 'Airtime / data' }
  }
  if (/\b(bought|purchase[ds]?)\b/i.test(t)) {
    return { kind: 'expense', direction: 'out', label: 'Purchase' }
  }
  if (/\b(you have paid|paid|payment (?:of|to|made)|pay(?:ment)? for|merchant|bill|yaka|umeme|nwsc|dstv|gotv|startimes)\b/i.test(t)) {
    return { kind: 'expense', direction: 'out', label: 'Payment' }
  }
  if (/\b(debited|debit)\b/i.test(t)) {
    return { kind: 'expense', direction: 'out', label: 'Account debit' }
  }
  if (/\b(you have sent|sent|transferred|transfer (?:of|to))\b/i.test(t)) {
    return { kind: 'expense', direction: 'out', label: 'Money sent' }
  }
  return null
}

/** Split a paste into individual messages: blank lines, then message starters inside a block. */
export function splitSmsMessages(text) {
  const blocks = String(text || '')
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n+/)
    .map((b) => b.trim())
    .filter(Boolean)

  const out = []
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean)
    let cur = []
    for (const line of lines) {
      const startsNew = cur.length > 0 && STARTERS.some((re) => re.test(line)) && moneyMatches(cur.join(' ')).length > 0
      if (startsNew) {
        out.push(cur.join(' '))
        cur = []
      }
      cur.push(line)
    }
    if (cur.length) out.push(cur.join(' '))
  }
  return out
}

export function parseSmsMessage(raw, { today = new Date().toISOString().slice(0, 10) } = {}) {
  const text = String(raw || '').replace(/\s+/g, ' ').trim()
  const base = { raw: text, amount: null, fee: 0, date: today, dateGuessed: true, counterparty: '', reason: '', ref: '', provider: detectProvider(text) }

  for (const [re, why] of SKIP_RULES) {
    if (re.test(text)) return { ...base, kind: 'skip', label: why, skipReason: why }
  }

  const cls = classify(text)
  const amount = findMainAmount(text)
  if (!cls || amount == null) {
    return { ...base, amount, kind: 'skip', label: 'Not recognised', skipReason: amount == null ? 'No amount found' : 'Could not tell if money came in or went out' }
  }

  const date = findSmsDate(text)
  return {
    ...base,
    kind: cls.kind,
    label: cls.label,
    amount,
    fee: cls.kind === 'income' ? 0 : findFee(text),
    date: date || today,
    dateGuessed: !date,
    counterparty: findCounterparty(text, cls.direction === 'out' ? 'out' : 'in'),
    reason: findReason(text),
    ref: findRef(text),
  }
}

export function parseSmsMessages(text, opts) {
  const seen = new Set()
  return splitSmsMessages(text).map((msg) => {
    const tx = parseSmsMessage(msg, opts)
    // Same message pasted twice
    const key = tx.ref || `${tx.date}|${tx.amount}|${tx.raw.slice(0, 60)}`
    if (tx.kind !== 'skip' && seen.has(key)) {
      return { ...tx, kind: 'skip', label: 'Duplicate', skipReason: 'Same transaction appears twice in this paste' }
    }
    seen.add(key)
    return tx
  })
}

const MERCHANT_HINTS = [
  [/shoprite|carrefour|supermarket|capital shoppers|quality (?:super|shopping)|mega standard|game stores|market|grocer/i, /grocer|food/i],
  [/shell|total ?energies|stabex|rubis|city oil|fuel|petrol|uber|bolt|safeboda|faras|taxi|boda/i, /transport|fuel/i],
  [/restaurant|cafe|caf\u00e9|coffee|java|cafe javas|pizza|kfc|chicken/i, /dining|eating|food/i],
  [/dstv|gotv|startimes|netflix|spotify|showmax|subscription/i, /subscription/i],
  [/rent|landlord/i, /rent|housing/i],
  [/hospital|clinic|pharmacy|chemist|medical/i, /health|medical/i],
  [/school|tuition|fees/i, /school|education/i],
]

function pickFrom(options, re, fallback) {
  return options.find((o) => re.test(o)) ?? fallback
}

/** Description saved on the row. The reference stays in it so re-imports can be spotted. */
export function describeSmsTx(tx) {
  const who = tx.counterparty
  let main
  if (tx.label === 'Cash deposit') main = who ? `Cash deposit · ${who}` : 'Cash deposit'
  else if (tx.label === 'Cash withdrawal') main = who ? `Cash withdrawal · ${who}` : 'Cash withdrawal'
  else if (tx.kind === 'income') main = who ? `From ${who}` : 'Money received'
  else main = who || tx.label
  const parts = [main]
  if (tx.reason && !main.toLowerCase().includes(tx.reason.toLowerCase())) parts.push(tx.reason)
  if (tx.ref) parts.push(`Ref ${tx.ref}`)
  return parts.join(' · ').slice(0, 1000)
}

/** Sensible defaults for the review screen, based on the user's Settings. */
export function smsDefaults(tx, { categories = [], paymentMethods = [], incomeSources = [] }) {
  const method =
    tx.provider === 'Bank'
      ? pickFrom(paymentMethods, /bank/i, paymentMethods[0] || 'Bank transfer')
      : pickFrom(paymentMethods, /mobile|momo|mtn|airtel/i, paymentMethods[0] || 'Mobile money')

  const hint = `${tx.counterparty} ${tx.reason} ${tx.raw}`
  let category = ''
  if (categories.length) {
    if (tx.kind === 'transfer') category = pickFrom(categories, /cash|atm/i, '')
    if (!category && /airtime|data|bundle/i.test(tx.raw)) category = pickFrom(categories, /airtime|data|subscription|phone|utilit/i, '')
    if (!category && /yaka|umeme|nwsc|water|electric/i.test(tx.raw)) category = pickFrom(categories, /utilit|housing|bill/i, '')
    for (const [re, catRe] of MERCHANT_HINTS) {
      if (category) break
      if (re.test(hint)) category = pickFrom(categories, catRe, '')
    }
    if (!category) category = inferLedgerCategory(`${tx.counterparty} ${tx.reason}`.trim() || hint, categories).category ?? categories[0]
  }

  let source = incomeSources.includes('Other') ? 'Other' : incomeSources[0] || 'Other'
  if (/salary|payroll|wages/i.test(hint) && incomeSources.includes('Salary')) source = 'Salary'

  return { payment_method: method, category, source }
}

/**
 * Messages read straight from the phone inbox: [{ body, date (ms) }].
 * The SMS timestamp fills in the date when the text itself has none.
 */
export function parseInboxMessages(messages) {
  const seen = new Set()
  const out = []
  for (const m of messages || []) {
    const received = m.date ? new Date(m.date) : null
    const receivedIso = received && !Number.isNaN(received.getTime())
      ? `${received.getFullYear()}-${pad(received.getMonth() + 1)}-${pad(received.getDate())}`
      : undefined
    let tx = parseSmsMessage(m.body, receivedIso ? { today: receivedIso } : undefined)
    if (receivedIso && tx.dateGuessed) tx = { ...tx, dateGuessed: false }
    const key = tx.ref || `${tx.date}|${tx.amount}|${tx.raw.slice(0, 60)}`
    if (tx.kind !== 'skip' && seen.has(key)) continue
    seen.add(key)
    out.push(tx)
  }
  // Oldest first reads more naturally in the review list.
  return out.sort((a, b) => a.date.localeCompare(b.date))
}
