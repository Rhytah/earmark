import { inferLedgerCategory } from './ledgerPaste'
import { applyOwnAccountRule } from './smsAutomation'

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
  // Airtel Money opens with the action in capitals: "RECEIVED. TID …", "SENT.TID …"
  /^(?:RECEIVED|SENT|PAID|WITHDRAWN|DEPOSITED|DEPOSIT|PAYMENT|BOUGHT|TRANSFERRED)\b\s*[.:,]/i,
  /^(?:Acct|A\/C|Account)\b/i,
  /^(?:Card|POS|ATM)\s+(?:purchase|payment|withdrawal|transaction)/i,
  /^Your (?:payment|transfer|deposit|withdrawal|MoMo|mobile money)\b/i,
  /^(?:UGX|USh|Shs)\s?\d/i,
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
  // The transaction's own ID first; "Merchant ID" or "Agent ID" are not references.
  const strong = text.match(
    /\b(?:Financial\s+Transaction\s+Id|Transaction\s+(?:Id|ID|No\.?|Ref(?:erence)?)|Trans(?:action)?\.?\s*ID|TxnId|TID|Txn\s*(?:Id|No)?)\s*[:#.]?\s*([A-Z0-9][A-Z0-9.-]{4,})/i,
  )
  const m =
    strong ||
    text.match(/\b(?<!(?:merchant|agent|till|meter)\s)(?:Ref(?:erence)?(?:\s*No\.?)?|ID)\s*[:#.]?\s*([A-Z0-9][A-Z0-9.-]{4,})/i)
  return m ? m[1].replace(/[.-]+$/, '') : ''
}

const PHONE = String.raw`\(?\+?\d[\d\s-]{7,}\d\)?`

const KEEP_CAPS = new Set(['MTN', 'KCB', 'ABSA', 'URA', 'NSSF', 'KFC', 'ATM', 'POS', 'UK', 'USA', 'DFCU', 'SMC', 'II', 'III'])

export function titleCase(name) {
  // SHOUTED NAMES → Title Case. Abbreviations stay in capitals: known ones, and words with no vowels (NWSC, DSTV).
  if (name !== name.toUpperCase()) return name
  return name
    .split(' ')
    .map((w) => {
      const bare = w.replace(/[^A-Z]/g, '')
      if (KEEP_CAPS.has(bare) || (bare.length >= 2 && !/[AEIOUY]/.test(bare) && !/^(?:RD|ST|LTD)$/.test(bare))) return w
      return w.charAt(0) + w.slice(1).toLowerCase()
    })
    .join(' ')
    .replace(/\b(?:Ltd|Plc|Llc)\b/g, (w) => (w === 'Ltd' ? 'Ltd' : w.toUpperCase()))
}

function cleanName(s) {
  const name = String(s || '')
    .replace(new RegExp(PHONE, 'g'), ' ') // phone numbers before or after the name
    .replace(/^(?:the\s+)?(?:agent|merchant|till)\b\s*(?:id|code|no\.?)?\s*[:#]?\s*/i, '')
    .replace(/^[\s,.:;()-]+|[\s,.:;()-]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
  if (name.replace(/[^A-Za-z]/g, '').length < 2) return ''
  if (/^(?:UGX|USh|Shs?|KES|KSh|TZS|RWF)\b/i.test(name)) return '' // "for UGX 10,000" is not a name
  if (/^(?:you|your|account|a\/c|mobile money|momo|wallet|agent|merchant|bank)$/i.test(name)) return ''
  return titleCase(name)
}

// Where a name ends: punctuation, a date, a balance or fee, or the next clause.
const NAME_END = new RegExp(
  String.raw`\s*(?:[(,;]|\.(?:\s|$)|\s-\s(?=\D)|\b(?:on|at|for|with|via|was|has|is|have|reason|message|ref|fee|fees|charge|charges|tax|tid|txn|trans\w*|id|new|your|bal\w*|avail\w*|date|token|valid|meter|units)\b|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|20\d{2}-\d{2}|$)`,
  'i',
)

function nameAfter(text, words) {
  const re = new RegExp(String.raw`\b(?:${words})\s+((?:${PHONE}\s*[-,]?\s*)?(?:the\s+)?(?:agent\s+(?:id\s*:?\s*)?(?:\d+\s*)?(?:-\s*)?(?:${PHONE}\s*[-,]?\s*)?)?)([A-Za-z&'@*][^]*)`, 'i')
  const m = text.match(re)
  if (!m) return ''
  const rest = m[2]
  const end = rest.search(NAME_END)
  return cleanName(rest.slice(0, end < 0 ? 60 : Math.min(end, 60)))
}

/** Bank narrations: "POS PURCHASE CARREFOUR OASIS MALL", "TRF FROM DAVID KAGGWA". */
export function nameFromNarration(s) {
  const n = String(s || '')
    .replace(/\b(?:POS|PURCHASE|CARD|PAYMENT|PMT|TRF|TRANSFER|EFT|RTGS|ACH|DR|CR|FROM|TO|AT|DEBIT|CREDIT|ONLINE|WEB|VISA|MASTERCARD)\b\s*/gi, ' ')
  const end = n.search(/\s\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\.\s|$/)
  return cleanName(n.slice(0, end))
}

function findCounterparty(text, direction, reason) {
  let name =
    direction === 'in'
      ? nameAfter(text, 'from|by') || nameAfter(text, 'at') // "from JOHN", "sent to you by PAUL", "deposited at agent …"
      : nameAfter(text, 'to|at') || nameAfter(text, 'for')
  if (!name && direction === 'from') name = nameAfter(text, 'from|at')
  // Bank alerts: the shop is in the narration or right after the amount ("DR UGX 45,000 POS SHELL NAKAWA").
  if (!name && reason) name = nameFromNarration(reason)
  if (!name) {
    const m = text.match(/\b(?:DR|CR)\s+(?:UGX|USh|Shs)?\s*[\d,]+(?:\.\d{1,2})?\s+([^.]+)/i)
    if (m) name = nameFromNarration(m[1])
  }
  return name
}

function findReason(text) {
  const m = text.match(/\b(?:Reason|Message|Narration|Description|Desc|Details|Memo|Note|Purpose)\s*[:-]\s*([^.\n]{1,80})/i)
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
  [/^(?!.*\b(?:sent|received|paid|withdrawn|bought|deposited|debited|credited|transferred|purchase)\b).*\bbalance (?:is|enquiry|inquiry)\b/i, 'Balance check'],
  [/\b(dial|win|promo|offer|bonus points|bundle offer|congratulations)\b(?!.*\b(sent|received|paid)\b)/i, 'Promotion'],
]

/** Classify one message. Order matters: specific phrases first. */
function classify(text) {
  const t = text
  // Money arriving: cash put into your own wallet or account
  if (/\bcash\s*deposit|\byou have deposited\b|^deposit(?:ed)?\b|\bdeposit of\b|\bdeposit(?:ed)?\b.{0,40}\b(?:to|into|in)\s+(?:your|a\/c|acct|account)/i.test(t)) {
    return { kind: 'income', direction: 'in', label: 'Cash deposit' }
  }
  // Clearly incoming, even though some of these contain "sent"
  if (
    /\b(?:you have received|you received|received from|(?:has been |was )?sent to you|has sent you|credited|credit alert|incoming)\b|^received\b|\bCR\s+(?:UGX|USh|Shs|\d)/i.test(t) &&
    !/\b(?:you have sent|you have paid|your payment|debited)\b/i.test(t)
  ) {
    return { kind: 'income', direction: 'in', label: 'Money received' }
  }
  // Moving own money to cash
  if (/\b(withdraw(?:n|al)?|cash ?out|atm)\b/i.test(t)) {
    return { kind: 'transfer', direction: 'from', label: 'Cash withdrawal' }
  }
  // Money leaving
  if (/\b(airtime|data bundle|internet bundle|\d+\s*[GM]B\b.{0,20}bundle|bundle)\b/i.test(t) && /\b(bought|purchase|paid|buy)\b/i.test(t)) {
    return { kind: 'expense', direction: 'out', label: 'Airtime / data' }
  }
  if (/\b(bought|purchase[ds]?)\b/i.test(t)) {
    return { kind: 'expense', direction: 'out', label: 'Purchase' }
  }
  if (/\b(you have paid|paid|payment (?:of|to|made|for)|your payment|pay(?:ment)? for|merchant|bill|yaka|umeme|nwsc|dstv|gotv|startimes)\b/i.test(t)) {
    return { kind: 'expense', direction: 'out', label: 'Payment' }
  }
  if (/\b(debited|debit)\b|\bDR\s+(?:UGX|USh|Shs|\d)/i.test(t)) {
    return { kind: 'expense', direction: 'out', label: 'Account debit' }
  }
  if (/\b(you have sent|sent|transferred|transfer (?:of|to))\b/i.test(t)) {
    return { kind: 'expense', direction: 'out', label: 'Money sent' }
  }
  // Last: a bare "received" with nothing that says it was your payment
  if (/\breceived\b/i.test(t) && !/\b(payment|paid)\b/i.test(t)) {
    return { kind: 'income', direction: 'in', label: 'Money received' }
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

export function parseSmsMessage(raw, { today = new Date().toISOString().slice(0, 10), ownAccounts = [] } = {}) {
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
  // Money moving between your own wallet and bank isn't spending or income.
  return applyOwnAccountRule({
    ...base,
    kind: cls.kind,
    label: cls.label,
    amount,
    fee: cls.kind === 'income' ? 0 : findFee(text),
    date: date || today,
    dateGuessed: !date,
    counterparty: findCounterparty(text, cls.direction, findReason(text)),
    reason: findReason(text),
    ref: findRef(text),
  }, ownAccounts)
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
  // Skip the reason when it only repeats the name (bank narrations like "POS PURCHASE SHELL NAKAWA").
  const reason = tx.reason?.toLowerCase()
  if (reason && !main.toLowerCase().includes(reason) && !(who && reason.includes(who.toLowerCase()))) parts.push(tx.reason)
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
export function parseInboxMessages(messages, { ownAccounts = [] } = {}) {
  const seen = new Set()
  const out = []
  for (const m of messages || []) {
    const received = m.date ? new Date(m.date) : null
    const receivedIso = received && !Number.isNaN(received.getTime())
      ? `${received.getFullYear()}-${pad(received.getMonth() + 1)}-${pad(received.getDate())}`
      : undefined
    let tx = parseSmsMessage(m.body, receivedIso ? { today: receivedIso, ownAccounts } : { ownAccounts })
    if (receivedIso && tx.dateGuessed) tx = { ...tx, dateGuessed: false }
    const key = tx.ref || `${tx.date}|${tx.amount}|${tx.raw.slice(0, 60)}`
    if (tx.kind !== 'skip' && seen.has(key)) continue
    seen.add(key)
    out.push(tx)
  }
  // Oldest first reads more naturally in the review list.
  return out.sort((a, b) => a.date.localeCompare(b.date))
}
