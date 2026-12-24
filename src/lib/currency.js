/**
 * Currencies. Amounts are stored in UGX; foreign entries also keep the original
 * amount and the rate (UGX per unit) that was used.
 */

export const HOME_CURRENCY = 'UGX'

/** Common choices offered when adding a currency. */
export const CURRENCY_SUGGESTIONS = ['USD', 'KES', 'EUR', 'GBP', 'TZS', 'RWF', 'AED', 'CNY', 'ZAR']

export function normalizeCurrencies(raw) {
  if (!Array.isArray(raw)) return []
  const seen = new Set()
  const out = []
  for (const c of raw) {
    const code = String(c?.code ?? '').trim().toUpperCase()
    const rate = Number(c?.rate)
    if (!/^[A-Z]{3}$/.test(code) || code === HOME_CURRENCY || seen.has(code) || !(rate > 0)) continue
    seen.add(code)
    out.push({ code, rate, updated_at: c?.updated_at ?? null })
  }
  return out.slice(0, 20)
}

/** Columns for an entry typed in `currency`. UGX stays as it is. */
export function toStoredAmount(original, currency, rate) {
  const value = Number(original)
  if (!currency || currency === HOME_CURRENCY) {
    return { amount: value, currency: HOME_CURRENCY, original_amount: null, fx_rate: null }
  }
  return {
    amount: Math.round(value * Number(rate)),
    currency,
    original_amount: value,
    fx_rate: Number(rate),
  }
}

/** "USD 20" for foreign entries, null for UGX ones. */
export function originalLabel(entry) {
  if (!entry?.currency || entry.currency === HOME_CURRENCY || entry.original_amount == null) return null
  const n = Number(entry.original_amount)
  const text = new Intl.NumberFormat('en-UG', { maximumFractionDigits: 2 }).format(n)
  return `${entry.currency} ${text}`
}

/**
 * Rates from a "latest" response keyed on UGX ({ rates: { USD: 0.00027 } }) into
 * UGX per unit, for the codes asked for.
 */
export function ratesFromUgxBase(json, codes) {
  const out = {}
  for (const code of codes) {
    const perUgx = Number(json?.rates?.[code])
    if (perUgx > 0) out[code] = Math.round((1 / perUgx) * 100) / 100
  }
  return out
}
