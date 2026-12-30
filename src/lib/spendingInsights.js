/**
 * Plain-language answers to "what do I spend most on?" and "what are my habits?"
 * for one month, compared with the months before it.
 *
 * Works on ordinary expense rows. Items saved from a scanned receipt are named
 * "Item · Shop", so they count both as a thing bought and as a visit to that shop.
 */

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const SMALL_BUY = 10_000 // UGX: a coffee, a boda ride, airtime

const monthOf = (date) => String(date || '').slice(0, 7)
const amountOf = (e) => Number(e.amount) || 0

function daysInMonth(month) {
  const [y, m] = month.split('-').map(Number)
  return new Date(y, m, 0).getDate()
}

/** "Sugar Kakira 2kg · Capital Shoppers" → { item: "Sugar Kakira 2kg", shop: "Capital Shoppers" } */
export function splitDescription(description) {
  const raw = String(description || '').replace(/\s+/g, ' ').trim()
  if (!raw || /^imported$/i.test(raw)) return { item: '', shop: '' }
  const at = raw.lastIndexOf(' · ')
  if (at > 0) return { item: raw.slice(0, at).trim(), shop: raw.slice(at + 3).trim() }
  return { item: raw, shop: '' }
}

/** Same thing, different size or spelling: "SUGAR 2KG" and "Sugar 1kg" both group as "sugar". */
export function itemKey(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:kg|g|gm|ml|l|ltrs?|litres?|pcs?|x|packs?|pk|pieces?|packets?|bottles?|bars?|rolls?|tins?|trays?|bunch(?:es)?|box(?:es)?)\b/g, ' ')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40)
}

export function group(rows, keyFn, labelFn) {
  const map = new Map()
  for (const e of rows) {
    const key = keyFn(e)
    if (!key) continue
    const g = map.get(key) || { key, label: labelFn(e), amount: 0, count: 0 }
    g.amount += amountOf(e)
    g.count += 1
    const label = labelFn(e)
    // Keep the shortest readable name ("Sugar" over "Sugar Kakira 2kg Promo").
    if (label && label.length < g.label.length) g.label = label
    map.set(key, g)
  }
  return [...map.values()]
}

/**
 * @param {object[]} history  expenses for `month` and the months before it
 * @param {object}   opts     { month: 'YYYY-MM', today?: Date, colors?: { [category]: color }, income?: number }
 */
export function buildSpendingInsights(history, { month, today = new Date(), colors = {}, income = 0 } = {}) {
  const rows = (history || []).filter((e) => amountOf(e) > 0)
  const current = rows.filter((e) => monthOf(e.date) === month)
  const past = rows.filter((e) => monthOf(e.date) < month)
  const pastMonths = [...new Set(past.map((e) => monthOf(e.date)))]
  const pastCount = pastMonths.length

  const total = current.reduce((s, e) => s + amountOf(e), 0)
  if (!current.length) return { hasData: false, total: 0, month }

  // ---- where it goes: categories, vs usual ----
  const pastByCat = {}
  for (const e of past) pastByCat[e.category] = (pastByCat[e.category] || 0) + amountOf(e)
  const categories = group(current, (e) => e.category, (e) => e.category)
    .map((c) => {
      const usual = pastCount ? pastByCat[c.key] / pastCount || 0 : null
      return {
        category: c.key,
        amount: c.amount,
        count: c.count,
        pct: Math.round((c.amount / total) * 100),
        color: colors[c.key],
        usual,
        changePct: usual ? Math.round(((c.amount - usual) / usual) * 100) : null,
      }
    })
    .sort((a, b) => b.amount - a.amount)

  // ---- what you buy most: items and shops ----
  const withParts = current.map((e) => ({ ...e, ...splitDescription(e.description) }))
  const items = group(withParts, (e) => itemKey(e.item), (e) => e.item)
    .map((g) => ({ name: g.label, amount: g.amount, count: g.count }))
    .sort((a, b) => b.amount - a.amount)
  const shops = group(
    withParts.filter((e) => e.shop),
    (e) => e.shop.toLowerCase(),
    (e) => e.shop,
  )
    .map((g) => ({ name: g.label, amount: g.amount, count: g.count }))
    .sort((a, b) => b.amount - a.amount)

  // ---- habits ----
  const isCurrentMonth = month === `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`
  const days = daysInMonth(month)
  const daysSoFar = isCurrentMonth ? Math.max(1, today.getDate()) : days
  const usualMonth = pastCount ? past.reduce((s, e) => s + amountOf(e), 0) / pastCount : null
  // Rent, school fees and other big one-offs happen once a month: count them once,
  // and spread only everyday spending over the days.
  const bigLimit = Math.max(200_000, (usualMonth || total) * 0.2)
  const isBig = (e) => amountOf(e) >= bigLimit
  const bigTotal = current.filter(isBig).reduce((s, e) => s + amountOf(e), 0)
  const everyday = total - bigTotal
  const perDay = everyday / daysSoFar
  const projected = isCurrentMonth ? Math.round(bigTotal + perDay * days) : total

  const habits = []

  if (isCurrentMonth && daysSoFar < days) {
    const vsIncome = income > 0 ? projected / income : null
    habits.push({
      id: 'pace',
      icon: 'gauge',
      tone: vsIncome != null && vsIncome > 1 ? 'bad' : vsIncome != null && vsIncome > 0.85 ? 'warn' : 'neutral',
      title: `About UGX ${short(perDay)} a day${bigTotal ? ' on everyday things' : ''}`,
      text:
        `At this pace you'll spend about UGX ${short(projected)} this month` +
        (vsIncome != null && vsIncome > 1
          ? `, more than your income.`
          : usualMonth
            ? `, ${compare(projected, usualMonth)} your usual UGX ${short(usualMonth)}.`
            : '.'),
    })
  } else if (usualMonth) {
    habits.push({
      id: 'month',
      icon: 'gauge',
      tone: total > usualMonth * 1.1 ? 'warn' : total < usualMonth * 0.9 ? 'good' : 'neutral',
      title: `UGX ${short(total)} this month`,
      text: `That's ${compare(total, usualMonth)} your usual UGX ${short(usualMonth)} a month.`,
    })
  }

  // A category well above its usual level is the clearest thing to act on.
  const jump = categories
    .filter((c) => c.changePct != null && c.changePct >= 25 && c.amount - c.usual >= 20_000)
    .sort((a, b) => b.amount - b.usual - (a.amount - a.usual))[0]
  if (jump) {
    habits.push({
      id: 'jump',
      icon: 'trend-up',
      tone: 'warn',
      title: `${jump.category} is up ${jump.changePct}%`,
      text: `UGX ${short(jump.amount)} so far, against a usual UGX ${short(jump.usual)} a month.`,
      to: { category: jump.category },
    })
  }

  // Things bought again and again.
  const repeat = items.filter((i) => i.count >= 3).sort((a, b) => b.amount - a.amount)[0]
  if (repeat) {
    habits.push({
      id: 'repeat',
      icon: 'repeat',
      tone: 'neutral',
      title: `${repeat.name}, ${repeat.count} times`,
      text: `That's UGX ${short(repeat.amount)} this month, about UGX ${short(repeat.amount / repeat.count)} each time.`,
      to: { q: repeat.name },
    })
  }

  // Small buys that add up.
  const small = current.filter((e) => amountOf(e) < SMALL_BUY)
  const smallTotal = small.reduce((s, e) => s + amountOf(e), 0)
  if (small.length >= 8 && smallTotal >= total * 0.08) {
    habits.push({
      id: 'small',
      icon: 'coins',
      tone: 'warn',
      title: `${small.length} small buys add up`,
      text: `Purchases under UGX ${short(SMALL_BUY)} came to UGX ${short(smallTotal)}, ${Math.round((smallTotal / total) * 100)}% of your spending.`,
    })
  }

  // The day of the week you spend most, over all the months we have.
  const byDay = Array(7).fill(0)
  for (const e of rows) {
    if (isBig(e)) continue
    const d = new Date(`${e.date}T12:00:00`).getDay()
    if (Number.isFinite(d)) byDay[d] += amountOf(e)
  }
  const allTotal = byDay.reduce((s, n) => s + n, 0)
  const topDay = byDay.indexOf(Math.max(...byDay))
  const topDayShare = allTotal ? byDay[topDay] / allTotal : 0
  if (rows.length >= 10 && topDayShare >= 0.2) {
    const weekend = allTotal ? (byDay[0] + byDay[6]) / allTotal : 0
    habits.push({
      id: 'day',
      icon: 'calendar',
      tone: 'neutral',
      title: `${DAY_NAMES[topDay]}s cost you most`,
      text:
        `${Math.round(topDayShare * 100)}% of your spending happens on ${DAY_NAMES[topDay]}s` +
        (weekend >= 0.4 ? `, and ${Math.round(weekend * 100)}% on weekends.` : '.'),
    })
  }

  const biggest = current.reduce((a, e) => (amountOf(e) > amountOf(a) ? e : a), current[0])
  if (biggest && amountOf(biggest) >= total * 0.2 && current.length > 1) {
    habits.push({
      id: 'biggest',
      icon: 'receipt',
      tone: 'neutral',
      title: `Biggest: ${splitDescription(biggest.description).item || biggest.category}`,
      text: `UGX ${short(amountOf(biggest))} on ${new Date(`${biggest.date}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${Math.round((amountOf(biggest) / total) * 100)}% of the month.`,
    })
  }

  if (categories[0] && categories.length > 1) {
    const down = categories
      .filter((c) => c.changePct != null && c.changePct <= -25 && c.usual - c.amount >= 20_000 && !isCurrentMonth)
      .sort((a, b) => b.usual - b.amount - (a.usual - a.amount))[0]
    if (down) {
      habits.push({
        id: 'down',
        icon: 'trend-down',
        tone: 'good',
        title: `${down.category} is down ${Math.abs(down.changePct)}%`,
        text: `You saved about UGX ${short(down.usual - down.amount)} there compared with a usual month.`,
        to: { category: down.category },
      })
    }
  }

  return {
    hasData: true,
    month,
    total,
    count: current.length,
    perDay,
    projected,
    isCurrentMonth,
    usualMonth,
    categories,
    items: items.slice(0, 6),
    shops: shops.slice(0, 5),
    hasItemDetail: withParts.some((e) => e.shop),
    habits: habits.slice(0, 5),
  }
}

function compare(a, b) {
  const pct = Math.round(((a - b) / b) * 100)
  if (Math.abs(pct) < 5) return 'about the same as'
  return pct > 0 ? `${pct}% more than` : `${Math.abs(pct)}% less than`
}

/** 1,234,567 → "1.23M", 45,300 → "45.3k", 900 → "900" */
export function short(n) {
  const v = Math.round(Number(n) || 0)
  if (Math.abs(v) >= 1_000_000) return `${+(v / 1_000_000).toFixed(2)}M`
  if (Math.abs(v) >= 10_000) return `${+(v / 1_000).toFixed(1)}k`
  return v.toLocaleString()
}
