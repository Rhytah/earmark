import { SUGGESTED_CATEGORIES } from './onboarding'

/** Same emoji the setup wizard shows, for the categories it suggests. */
const EXACT = new Map(SUGGESTED_CATEGORIES.map((c) => [c.category.toLowerCase(), c.emoji]))

/**
 * Guesses for any other name, checked in order — the first match wins, so the
 * more specific words come before broad ones like "food" or "bills".
 */
const KEYWORDS = [
  [/not in budget|^other\b|misc|uncategori[sz]ed/, '📦'],
  [/invest|shares|unit trust|stocks?\b/, '📈'],
  [/emergency|rainy/, '🛟'],
  [/sav(e|ing)|sacco|piggy/, '🐷'],
  [/\brent|hous|home|mortgage/, '🏠'],
  [/electric|power|umeme|yaka|utilit/, '⚡'],
  [/water|nwsc/, '💧'],
  [/fuel|petrol|diesel|gas\b/, '⛽'],
  [/car\b|vehicle|mechanic|parking|car service/, '🚗'],
  [/boda|taxi|transport|uber|bolt|\bbus\b|travel to|commut/, '🚌'],
  [/flight|trip|travel|holiday|vacation/, '🧳'],
  [/airtime|data|internet|wifi|phone|mobile/, '📱'],
  [/grocer|market|supermarket|shopping list/, '🛒'],
  [/restaurant|dining|eat(ing)? out|takeaway|lunch|dinner|breakfast|meal/, '🍽️'],
  [/drink|bar\b|beer|alcohol/, '🍻'],
  [/coffee|tea\b|cafe/, '☕'],
  [/food|snack/, '🍲'],
  [/school|fees|tuition|education|course|books?\b/, '🎒'],
  [/health|medic|hospital|clinic|pharmac|doctor|dental/, '🩺'],
  [/insur/, '🛡️'],
  [/gym|fitness|sport|workout/, '🏋️'],
  [/salon|hair|beauty|barber|nails|cosmetic/, '💇'],
  [/cloth|fashion|shoes|wardrobe/, '👕'],
  [/baby|kids?\b|child|nanny|house ?help|maid/, '🧸'],
  [/family|parents|mum|dad|relatives|support/, '👨‍👩‍👧'],
  [/church|tithe|offering|mosque|zakat/, '⛪'],
  [/gift|charity|donat|giving|wedding|funeral|party contribution/, '🎁'],
  [/subscri|netflix|dstv|gotv|spotify|showmax|stream/, '📺'],
  [/entertain|\bfun\b|outing|movie|cinema|party|leisure|hobby/, '🎉'],
  [/loan|debt|credit|repay/, '💳'],
  [/business|stock|inventory|supplies/, '🧾'],
  [/\bpets?\b|dog|cat\b/, '🐾'],
  [/\btax|ura\b/, '🏛️'],
  [/repair|maintenance|furniture|household/, '🛠️'],
]

export const DEFAULT_EMOJI = '🏷️'

/**
 * An emoji for a budget category: the line's own `emoji` if it has one,
 * then the setup wizard's, then a guess from the name.
 */
export function categoryEmoji(category, line = null) {
  if (line?.emoji) return line.emoji
  const name = String(category || '').trim().toLowerCase()
  if (!name) return DEFAULT_EMOJI
  if (EXACT.has(name)) return EXACT.get(name)
  for (const [pattern, emoji] of KEYWORDS) if (pattern.test(name)) return emoji
  return DEFAULT_EMOJI
}
