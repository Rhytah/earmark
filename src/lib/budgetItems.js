/**
 * Things you buy within a budget line and how long each should last:
 * "Sugar, 2 kg, every month". Expenses refill them. An expense counts when it is
 * in the item's line and its description names the item ("Sugar 2kg · Carrefour").
 *
 * Items live on the budget line (`line.items`), so personal and shared budgets both
 * carry them. Pure: no storage or network here.
 *
 * item = { id, name, aka, qty, unit, lasts, lasts_unit, price, ignored: [expenseId], counts: [{ date, left, bought }] }
 * A count is what you said was left at the end of that day; `bought` is how much of
 * that day's shopping it already includes, so shopping logged later that day adds to it.
 */

export const UNITS = [
  { id: 'pcs', one: 'piece', many: 'pieces', words: ['pc', 'pcs', 'piece', 'pieces'] },
  { id: 'kg', one: 'kg', many: 'kg', words: ['kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms'] },
  { id: 'g', one: 'g', many: 'g', words: ['g', 'gm', 'gms', 'gram', 'grams'] },
  { id: 'l', one: 'litre', many: 'litres', words: ['l', 'ltr', 'ltrs', 'litre', 'litres', 'liter', 'liters'] },
  { id: 'ml', one: 'ml', many: 'ml', words: ['ml', 'mls'] },
  { id: 'packet', one: 'packet', many: 'packets', words: ['packet', 'packets', 'pack', 'packs', 'pkt', 'pkts', 'sachet', 'sachets'] },
  { id: 'bottle', one: 'bottle', many: 'bottles', words: ['bottle', 'bottles'] },
  { id: 'bar', one: 'bar', many: 'bars', words: ['bar', 'bars'] },
  { id: 'roll', one: 'roll', many: 'rolls', words: ['roll', 'rolls'] },
  { id: 'tin', one: 'tin', many: 'tins', words: ['tin', 'tins', 'can', 'cans'] },
  { id: 'tray', one: 'tray', many: 'trays', words: ['tray', 'trays'] },
  { id: 'bunch', one: 'bunch', many: 'bunches', words: ['bunch', 'bunches'] },
  { id: 'box', one: 'box', many: 'boxes', words: ['box', 'boxes', 'carton', 'cartons'] },
]
const UNIT_BY_ID = Object.fromEntries(UNITS.map((u) => [u.id, u]))
const UNIT_BY_WORD = Object.fromEntries(UNITS.flatMap((u) => u.words.map((w) => [w, u.id])))
/** Units that convert into each other, as [family, size]. */
const MEASURE = { kg: ['weight', 1000], g: ['weight', 1], l: ['volume', 1000], ml: ['volume', 1] }

export const LASTS_UNITS = [
  { id: 'day', one: 'day', many: 'days', days: 1 },
  { id: 'week', one: 'week', many: 'weeks', days: 7 },
  { id: 'month', one: 'month', many: 'months', days: 30 },
]
const LASTS_BY_ID = Object.fromEntries(LASTS_UNITS.map((u) => [u.id, u]))

const MAX_ITEMS = 60
const MAX_COUNTS = 24
const MAX_IGNORED = 200

/** Below this share of a refill, what's left over isn't worth mentioning. */
const TRACE = 0.05
/** Refills this close to the planned date count as on time. */
const ON_TIME_DAYS = 1
/** A refill later than this many planned refills, and at least this many days, means some weren't logged. */
const GAP_REFILLS = 2
const GAP_DAYS = 30

// ── Dates (local 'YYYY-MM-DD') ─────────────────────────────────────────────

const pad = (n) => String(n).padStart(2, '0')
const DATE = /^\d{4}-\d{2}-\d{2}$/
const dayNumber = (s) => {
  const [y, m, d] = String(s).split('-').map(Number)
  return Math.round(Date.UTC(y, m - 1, d) / 86400000)
}
/** Whole days from a to b (negative when b is earlier). */
export const daysBetween = (a, b) => dayNumber(b) - dayNumber(a)
export function addDays(date, n) {
  const d = new Date((dayNumber(date) + n) * 86400000)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

// ── Items ──────────────────────────────────────────────────────────────────

const positive = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0)
const round = (n) => Math.round(n * 1000) / 1000

export function normalizeItem(raw) {
  const name = String(raw?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)
  if (!name) return null
  return {
    id: String(raw.id || name.toLowerCase()).slice(0, 60),
    name,
    aka: String(raw.aka ?? '').replace(/\s+/g, ' ').trim().slice(0, 120),
    qty: positive(raw.qty) || 1,
    unit: UNIT_BY_ID[raw.unit] ? raw.unit : 'pcs',
    lasts: Math.min(1000, Math.max(1, Math.round(positive(raw.lasts)) || 1)),
    lasts_unit: LASTS_BY_ID[raw.lasts_unit] ? raw.lasts_unit : 'month',
    price: Math.round(positive(raw.price)),
    ignored: (Array.isArray(raw.ignored) ? raw.ignored : []).map(String).slice(-MAX_IGNORED),
    counts: (Array.isArray(raw.counts) ? raw.counts : [])
      .filter((c) => DATE.test(String(c?.date)) && Number(c.left) >= 0)
      .map((c) => ({ date: c.date, left: Number(c.left), bought: positive(c.bought) }))
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-MAX_COUNTS),
  }
}

export function normalizeItems(raw) {
  return (Array.isArray(raw) ? raw : []).map(normalizeItem).filter(Boolean).slice(0, MAX_ITEMS)
}

/** How many days the planned quantity should last. */
export const lastsDays = (item) => item.lasts * LASTS_BY_ID[item.lasts_unit].days

/** What the item costs per month at the planned pace. 0 when it has no price. */
export const monthlyCost = (item) => Math.round((item.price / lastsDays(item)) * (365 / 12))

const number = (n) => new Intl.NumberFormat('en-US', { maximumFractionDigits: n >= 10 ? 0 : n >= 1 ? 1 : 2 }).format(n)

/** "2 kg", "1 bar", "3 bars". */
export function formatQty(n, unit) {
  // Under 1 kg or litre reads better in the smaller unit: "300 g", not "0.3 kg".
  if ((unit === 'kg' || unit === 'l') && n > 0 && n < 1) {
    return `${number(Math.max(10, Math.round(n * 100) * 10))} ${unit === 'kg' ? 'g' : 'ml'}`
  }
  const u = UNIT_BY_ID[unit] || UNIT_BY_ID.pcs
  const text = number(n)
  return `${text} ${text === '1' ? u.one : u.many}`
}

export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

export function describePlan(item) {
  const u = LASTS_BY_ID[item.lasts_unit]
  return `${formatQty(item.qty, item.unit)} every ${item.lasts === 1 ? u.one : `${item.lasts} ${u.many}`}`
}

// ── Reading an expense's description ───────────────────────────────────────

function singular(word) {
  if (word.length <= 3 || word.endsWith('ss')) return word
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`
  if (/(ches|shes|xes|sses|oes)$/.test(word)) return word.slice(0, -2)
  return word.endsWith('s') ? word.slice(0, -1) : word
}

const wordsOf = (text) =>
  String(text || '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map(singular)

/** How many words of the item's name (or another name for it) the text contains; 0 = not this item. */
function matchScore(item, words) {
  let best = 0
  for (const name of [item.name, ...item.aka.split(',')]) {
    const need = wordsOf(name)
    if (need.length && need.every((w) => words.has(w))) best = Math.max(best, need.length)
  }
  return best
}

const FRACTIONS = { half: 0.5, quarter: 0.25, '½': 0.5, '¼': 0.25, '¾': 0.75 }
const NUM = String.raw`\d+\s*/\s*\d+|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:[.,]\d+)?|half|quarter|[½¼¾]`

function toNumber(text) {
  if (FRACTIONS[text]) return FRACTIONS[text]
  if (text.includes('/')) {
    const [a, b] = text.split('/').map(Number)
    return b ? a / b : 0
  }
  if (/^\d{1,3}(,\d{3})+/.test(text)) return Number(text.replace(/,/g, ''))
  return Number(text.replace(',', '.')) || 0
}

function convert(n, from, to) {
  if (from === to) return n
  const a = MEASURE[from]
  const b = MEASURE[to]
  if (a && b) return a[0] === b[0] ? (n * a[1]) / b[1] : null
  // Counting pieces: a packet or a bar is one of them.
  if (!a && to === 'pcs') return n
  return null
}

/**
 * The quantity written in a description, in the item's unit, or null.
 * Reads "2kg", "2 x 500g", "500g x 2", "half kg", "x3" and a bare "3".
 */
export function readQuantity(text, item, amount = 0) {
  let rest = ` ${String(text || '').toLowerCase()} `
  // Numbers that belong to the name ("Omo 500") aren't quantities.
  for (const name of [item.name, ...item.aka.split(',')]) {
    const n = name.trim().toLowerCase()
    if (n && /\d/.test(n)) rest = rest.replace(n, ' ')
  }
  const units = Object.keys(UNIT_BY_WORD).sort((a, b) => b.length - a.length).join('|')
  const sizes = [...rest.matchAll(new RegExp(String.raw`([^\p{L}\p{N}.,/])(${NUM})\s*(?:a\s+)?(${units})(?![\p{L}\p{N}])`, 'gu'))]
  // "Coke 500ml 3 bottles" is 3 bottles: the size it comes in isn't how many.
  for (const sized of sizes) {
    const each = convert(toNumber(sized[2].replace(/\s/g, '')), UNIT_BY_WORD[sized[3]], item.unit)
    const before = rest.slice(0, sized.index + 1).match(/(?:^|\s)(\d+)\s*[x×*]\s*$/)
    const after = rest.slice(sized.index + sized[0].length).match(/^\s*[x×*]\s*(\d+)(?![\p{L}\p{N}])/u)
    const times = Number(before?.[1] || after?.[1] || 1)
    if (each > 0 && times > 0) return round(each * times)
    // "2 x 500g" of something counted in packets is 2 of them.
    if ((before || after) && !MEASURE[item.unit]) return times
  }
  if (sizes.length) return null
  const bare = rest.match(new RegExp(String.raw`[^\p{L}\p{N}.,/](?:[x×*]\s*)?(${NUM})(?:\s*[x×*])?(?![\p{L}\p{N}]|[.,/]\d)`, 'u'))
  const n = bare ? toNumber(bare[1].replace(/\s/g, '')) : 0
  // A big bare number is a price, a reference or a year, not how many.
  return n > 0 && n !== Number(amount) && n <= item.qty * 20 ? round(n) : null
}

/** "3 kg", "1 tray", exactly as an expense's description spells it. */
export function quantityText(qty, unit) {
  const u = UNIT_BY_ID[unit] || UNIT_BY_ID.pcs
  return `${qty} ${Number(qty) === 1 ? u.one : u.many}`
}

/** What was bought is the part before " · shop". */
const headOf = (text) => {
  const at = text.search(/\s+·\s+/)
  return at === -1 ? [text, ''] : [text.slice(0, at), text.slice(at)]
}

/**
 * Put how much was bought into a description: ("Eggs · Carrefour", 1, 'tray') → "Eggs 1 tray · Carrefour".
 * It replaces a quantity of the same kind already written there. Without a quantity the text stays as it is.
 */
export function joinQuantity(description, qty, unit) {
  const text = String(description || '').trim()
  const n = round(positive(qty))
  if (!text || !n) return text
  const same = UNITS.filter((u) => u.id === unit || (MEASURE[u.id] && MEASURE[u.id][0] === MEASURE[unit]?.[0]))
  const words = same.flatMap((u) => u.words).sort((a, b) => b.length - a.length).join('|')
  const [head, tail] = headOf(text)
  const written = new RegExp(
    String.raw`(^|\s)(?:\d+\s*[x×*]\s*)?(?:${NUM})\s*(?:a\s+)?(?:${words})(?:\s*[x×*]\s*\d+)?(?![\p{L}\p{N}])(?:\s+of(?=\s))?`, 'iu',
  )
  const name = head.replace(written, ' ').replace(/\s+/g, ' ').trim()
  return `${name || head} ${quantityText(n, unit)}${tail}`
}

/**
 * The reverse, for editing: "Eggs 1 tray · Carrefour" → { description: "Eggs · Carrefour", qty: '1', unit: 'tray' }.
 * Only takes a quantity out when joinQuantity would write back the very same text.
 */
export function splitQuantity(description) {
  const text = String(description || '')
  const [head, tail] = headOf(text)
  const m = head.match(/^(.*\S)\s+(\d+(?:\.\d+)?)\s+(\p{L}+)$/u)
  const unit = m && UNIT_BY_WORD[m[3]]
  if (unit) {
    const parts = { description: m[1] + tail, qty: m[2], unit }
    if (joinQuantity(parts.description, parts.qty, unit) === text) return parts
  }
  return { description: text, qty: '', unit: '' }
}

/** One purchase can name several things: "Sugar 2kg, rice 5kg and soap". */
const partsOf = (description) =>
  String(description || '')
    .split(/\s+·\s+|[;+&\n]|,(?!\d)|\s+and\s+/i)
    .map((s) => s.trim())
    .filter(Boolean)

/** Whether a description is about a single purchase; its shop (" · Carrefour") doesn't count. */
export const namesOneThing = (description) => partsOf(headOf(String(description || ''))[0]).length === 1

/**
 * Which of a line's items an expense refills: [{ item, qty, estimated }].
 * Without a written quantity it's worked out from the price paid, else taken as one planned refill.
 */
export function itemsInExpense(items, expense) {
  const parts = partsOf(expense.description)
  const found = new Map()
  const look = (text, amount) => {
    const words = new Set(wordsOf(text))
    let best = null
    let bestScore = 0
    for (const item of items) {
      const score = matchScore(item, words)
      if (score > bestScore) [best, bestScore] = [item, score]
    }
    if (!best || found.has(best.id)) return
    const written = readQuantity(text, best, expense.amount)
    if (written) return found.set(best.id, { item: best, qty: written, estimated: false })
    const byPrice = best.price && amount ? amount / best.price : 1
    // Prices move a little; within a quarter of the usual one is still one refill.
    const refills = byPrice > 0.75 && byPrice < 1.25 ? 1 : byPrice
    return found.set(best.id, { item: best, qty: round(best.qty * refills), estimated: true })
  }
  const wanted = parts.filter((p) => {
    const words = new Set(wordsOf(p))
    return items.some((i) => matchScore(i, words) > 0)
  })
  // The price only says how much was bought when it paid for one thing.
  for (const p of wanted) look(p, wanted.length === 1 ? Number(expense.amount) || 0 : 0)
  // Names that contain a separator, like "Salt and pepper".
  if (!wanted.length) look(expense.description, Number(expense.amount) || 0)
  return [...found.values()].filter(({ item }) => !item.ignored.includes(String(expense.id)))
}

// ── What's left ────────────────────────────────────────────────────────────

/** The refill as it was planned: `early` days before the planned date (negative = after it). */
export function refillTiming(early) {
  if (early === null || early === undefined) return null
  if (early > ON_TIME_DAYS) return 'early'
  return early < -ON_TIME_DAYS ? 'late' : 'on-time'
}

/**
 * Follow one item through its purchases and counts, using it up evenly in between.
 * `purchases`: [{ id, date, qty, estimated, amount, description }].
 */
export function trackItem(item, purchases, today) {
  const span = lastsDays(item)
  const rate = item.qty / span
  const past = purchases.filter((p) => p.date <= today).sort((a, b) => a.date.localeCompare(b.date))
  const dates = [...new Set([...past.map((p) => p.date), ...item.counts.filter((c) => c.date <= today).map((c) => c.date)])].sort()

  let level = 0
  let on = null
  let full = item.qty // what a full bar means: the most there was since the last refill
  let plannedOut = null // when the last refill was planned to run out
  let finished = null // { date, early }: you said it ran out, that many days before planned
  const refills = []

  for (const date of dates) {
    const before = on === null ? 0 : Math.max(0, level - rate * daysBetween(on, date))
    const bought = past.filter((p) => p.date === date)
    const total = bought.reduce((s, p) => s + p.qty, 0)
    const count = item.counts.find((c) => c.date === date)
    // Counted before that day's shopping, the count is what was left over.
    const leftover = count && count.bought < total ? Math.max(0, count.left - count.bought) : before
    level = count ? count.left + Math.max(0, total - count.bought) : before + total

    if (total > 0) {
      const early = plannedOut === null ? null : daysBetween(date, plannedOut)
      refills.push({
        date,
        qty: round(total),
        amount: bought.reduce((s, p) => s + (Number(p.amount) || 0), 0),
        estimated: bought.some((p) => p.estimated),
        purchases: bought,
        early,
        timing: refillTiming(early),
        leftover: leftover > item.qty * TRACE ? round(leftover) : 0,
        leftoverKnown: Boolean(count && count.bought < total),
      })
      finished = null
    }
    if (total > 0 || plannedOut === null) {
      full = Math.max(level, item.qty)
      plannedOut = addDays(date, Math.floor(level / rate + 1e-6))
    }
    if (count && level <= 0 && plannedOut !== null) finished = { date, early: Math.max(0, daysBetween(date, plannedOut)) }
    on = date
  }

  const left = on === null ? 0 : Math.max(0, level - rate * daysBetween(on, today))
  const runsOut = on === null ? null : addDays(on, Math.floor(level / rate + 1e-6))
  const daysLeft = runsOut === null ? null : daysBetween(today, runsOut)
  const lowDays = Math.max(1, Math.min(7, Math.round(span * 0.2)))
  const state = on === null ? 'new' : left <= 0 || daysLeft <= 0 ? 'out' : daysLeft <= lowDays ? 'low' : 'ok'

  return {
    item,
    left: state === 'out' ? 0 : round(left),
    full: round(full),
    pct: state === 'out' || state === 'new' ? 0 : Math.max(2, Math.min(100, Math.round((left / full) * 100))),
    runsOut,
    daysLeft,
    state,
    finished,
    refills,
    last: refills[refills.length - 1] || null,
    pace: usualPace(item, refills),
  }
}

/** The refills since the last long gap: nobody knows what was bought during one. */
function sinceGap(item, refills) {
  const gap = Math.max(GAP_DAYS, GAP_REFILLS * lastsDays(item))
  return refills.slice(Math.max(0, refills.findLastIndex((r) => r.early !== null && -r.early > gap)))
}

/**
 * How long the planned quantity really lasts, from three or more refills with no long gap between them:
 * everything bought before the latest one was used between the first and the latest.
 * Null until there's enough to go on, or when it matches the plan.
 */
function usualPace(item, allRefills) {
  const refills = sinceGap(item, allRefills)
  if (refills.length < 3) return null
  // Assumed leftovers come from the plan itself, so only ones you told us about count.
  const known = (r) => (r.leftoverKnown ? r.leftover : 0)
  const used = refills.slice(0, -1).reduce((s, r) => s + r.qty, 0)
    + known(refills[0]) - known(refills[refills.length - 1])
  const days = daysBetween(refills[0].date, refills[refills.length - 1].date)
  if (!(used > 0) || days <= 0) return null
  const planned = lastsDays(item)
  const actual = Math.max(1, Math.round((item.qty / used) * days))
  return Math.abs(actual - planned) >= Math.max(2, planned * 0.1) ? { days: actual, faster: actual < planned } : null
}

/** Amounts you can actually buy: whole trays or packets, half kilos and litres. */
const BUY_STEP = { kg: 0.5, l: 0.5, g: 50, ml: 50 }

/**
 * What's still there from earlier shopping when a period starts, and what it takes to get
 * through the period. `row` is from trackItem, `range` is { start, end }.
 * Null when nothing will be left by then, or the period is over.
 */
export function periodCover(row, range, today) {
  const { item, left, runsOut, state } = row
  if (state === 'new' || state === 'out' || range.end < today) return null
  const from = range.start > today ? range.start : today
  if (runsOut <= from) return null
  const rate = item.qty / lastsDays(item)
  const start = Math.max(0, left - rate * daysBetween(today, from))
  const short = rate * (daysBetween(from, range.end) + 1) - start
  const daysShort = daysBetween(runsOut, range.end) + 1
  const step = BUY_STEP[item.unit] || 1
  let more = short > 0 ? round(Math.round(short / step) * step) : 0
  // A day or two short is close enough; more than that needs another one.
  if (!more && daysShort > 3) more = step
  return { runsOut, more, until: more ? addDays(runsOut, Math.floor(more / rate + 1e-6)) : runsOut, covered: daysShort <= 0 }
}

const URGENCY = { out: 0, low: 1, ok: 2, new: 3 }

/** Every item in the budget with where it stands, most urgent first. */
export function trackBudgetItems(budget, expenses, today) {
  const byCategory = new Map()
  for (const e of expenses || []) {
    if (!byCategory.has(e.category)) byCategory.set(e.category, [])
    byCategory.get(e.category).push(e)
  }
  const rows = []
  for (const line of budget || []) {
    const items = normalizeItems(line.items)
    if (!items.length) continue
    const purchases = new Map(items.map((i) => [i.id, []]))
    for (const e of byCategory.get(line.category) || []) {
      for (const { item, qty, estimated } of itemsInExpense(items, e)) {
        purchases.get(item.id).push({
          id: e.id, date: String(e.date).slice(0, 10), qty, estimated, amount: Number(e.amount) || 0, description: e.description,
        })
      }
    }
    for (const item of items) rows.push({ ...trackItem(item, purchases.get(item.id), today), category: line.category, line })
  }
  return rows.sort(
    (a, b) =>
      URGENCY[a.state] - URGENCY[b.state] ||
      (a.daysLeft ?? 0) - (b.daysLeft ?? 0) ||
      a.item.name.localeCompare(b.item.name),
  )
}

/** What an expense being typed would do to the items it names. `expense.id` is left out of the "before". */
export function previewRefills(budget, expenses, expense, today) {
  const line = (budget || []).find((b) => b.category === expense.category)
  const items = normalizeItems(line?.items)
  if (!items.length || !expense.date || expense.date > today) return []
  const matches = itemsInExpense(items, expense)
  if (!matches.length) return []
  const others = (expenses || []).filter((e) => e.id !== expense.id)
  const after = trackBudgetItems([line], [...others, { ...expense, id: expense.id ?? 'draft' }], today)
  return matches.map(({ item, qty, estimated }) => {
    const row = after.find((r) => r.item.id === item.id)
    return { ...row, qty, estimated, refill: row.refills.find((r) => r.date === expense.date) || null }
  })
}

// ── Changing items ─────────────────────────────────────────────────────────

const newId = () => `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`

/** Add or change an item, moving it when its line changed. Returns { budget } or { error }. */
export function saveItem(budget, category, draft) {
  const item = normalizeItem({ ...draft, id: draft.id || newId() })
  if (!item) return { error: 'Give the item a name.' }
  if (!positive(draft.qty)) return { error: 'Enter how much you buy.' }
  if (!positive(draft.lasts)) return { error: 'Enter how long it should last.' }
  const target = budget.find((b) => b.category === category)
  if (!target) return { error: 'Pick a budget line for it.' }
  const others = normalizeItems(target.items).filter((i) => i.id !== item.id)
  if (others.some((i) => i.name.toLowerCase() === item.name.toLowerCase())) {
    return { error: `You already track ${item.name} in ${category}.` }
  }
  if (others.length >= MAX_ITEMS) return { error: `${category} already has ${MAX_ITEMS} items.` }
  return {
    item,
    budget: budget.map((line) => {
      const items = normalizeItems(line.items)
      if (line.category !== category) {
        return items.some((i) => i.id === item.id) ? { ...line, items: items.filter((i) => i.id !== item.id) } : line
      }
      const at = items.findIndex((i) => i.id === item.id)
      return { ...line, items: at === -1 ? [...items, item] : items.map((i) => (i.id === item.id ? item : i)) }
    }),
  }
}

export function deleteItem(budget, id) {
  return budget.map((line) =>
    line.items?.length ? { ...line, items: normalizeItems(line.items).filter((i) => i.id !== id) } : line,
  )
}

/** Record what's left. `bought` is how much of that day's shopping the count already includes. */
export function withCount(item, { date, left, bought = 0 }) {
  return normalizeItem({ ...item, counts: [...item.counts.filter((c) => c.date !== date), { date, left, bought }] })
}

/** This expense isn't this item after all. */
export function withIgnored(item, expenseId) {
  return normalizeItem({ ...item, ignored: [...item.ignored.filter((x) => x !== String(expenseId)), String(expenseId)] })
}

/** How far back to read expenses for items: long enough for something bought once a year. */
export const ITEM_HISTORY_MONTHS = 13
