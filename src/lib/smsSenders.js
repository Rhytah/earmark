/**
 * Recognise who an SMS sender is (MTN MoMo, Airtel Money, a bank…) from its sender ID,
 * so the import picker can put the likely money senders first and tick them for you.
 */

// Order matters: the first match wins, so specific names come before generic words.
const KNOWN_SENDERS = [
  { group: 'momo', name: 'MTN MoMo', re: /mtn\s*-?\s*(?:mo\s*mo|mob(?:ile)?\s*money)|^momo(?:pay)?$|\bmomo\b/i },
  { group: 'momo', name: 'Airtel Money', re: /airtel\s*-?\s*money|airtelmoney|^airtel$/i },
  { group: 'momo', name: 'M-Pesa', re: /m-?pesa/i },
  { group: 'momo', name: 'Tigo Pesa', re: /tigo\s*-?\s*pesa/i },
  { group: 'momo', name: 'Halo Pesa', re: /halo\s*-?\s*pesa/i },
  { group: 'bank', name: 'Stanbic Bank', re: /stanbic/i },
  { group: 'bank', name: 'Centenary Bank', re: /centenary|cente\s*-?\s*bank|^cente/i },
  { group: 'bank', name: 'Absa', re: /absa|barclays/i },
  { group: 'bank', name: 'dfcu Bank', re: /dfcu/i },
  { group: 'bank', name: 'Equity Bank', re: /equity/i },
  { group: 'bank', name: 'Standard Chartered', re: /stan\s*chart|standard\s*chartered|^scb/i },
  { group: 'bank', name: 'DTB', re: /^dtb|diamond\s*trust/i },
  { group: 'bank', name: 'Bank of Africa', re: /^boa(?:ug)?$|bank\s*of\s*africa/i },
  { group: 'bank', name: 'KCB', re: /^kcb/i },
  { group: 'bank', name: 'NCBA', re: /ncba/i },
  { group: 'bank', name: 'Housing Finance', re: /housing\s*finance|^hfb/i },
  { group: 'bank', name: 'PostBank', re: /post\s*bank/i },
  { group: 'bank', name: 'Ecobank', re: /ecobank/i },
  { group: 'bank', name: 'I&M Bank', re: /i\s*&\s*m|^imbank/i },
  { group: 'bank', name: 'Exim Bank', re: /exim/i },
  { group: 'bank', name: 'Finance Trust', re: /finance\s*trust|^ftb/i },
  { group: 'bank', name: 'Opportunity Bank', re: /opportunity/i },
  { group: 'bank', name: 'Pride Bank', re: /^pride/i },
  { group: 'bank', name: 'UBA', re: /^uba/i },
  { group: 'bank', name: 'GTBank', re: /gt\s*bank/i },
  { group: 'bank', name: 'Cairo Bank', re: /cairo/i },
  { group: 'bank', name: 'Tropical Bank', re: /tropical/i },
  { group: 'bank', name: 'Orient Bank', re: /orient/i },
  { group: 'bank', name: 'Bank', re: /bank|sacco|microfinance/i },
  { group: 'wallet', name: 'Chipper Cash', re: /chipper/i },
  { group: 'wallet', name: 'Eversend', re: /eversend/i },
  { group: 'wallet', name: 'Flutterwave', re: /flutterwave/i },
  { group: 'wallet', name: 'Wave', re: /^wave$/i },
]

export const SENDER_GROUP_LABEL = { momo: 'Mobile money', bank: 'Bank', wallet: 'Wallet' }

/** { group, name } for a known money sender, or null. */
export function classifySender(address) {
  const a = String(address || '').trim()
  if (!a) return null
  const hit = KNOWN_SENDERS.find((k) => k.re.test(a))
  return hit ? { group: hit.group, name: hit.name } : null
}

/**
 * Sort senders from the phone (address, count, moneyCount, lastDate) so the likely money
 * senders come first. Each gets { known, likely }.
 */
export function rankSenders(senders) {
  const groupRank = { momo: 0, bank: 1, wallet: 2 }
  return (senders || [])
    .map((s) => {
      const known = classifySender(s.address)
      const moneyCount = Number(s.moneyCount) || 0
      return { ...s, moneyCount, count: Number(s.count) || 0, known, likely: Boolean(known) || moneyCount > 0 }
    })
    .sort((a, b) => {
      if (a.likely !== b.likely) return a.likely ? -1 : 1
      const ga = a.known ? groupRank[a.known.group] : 3
      const gb = b.known ? groupRank[b.known.group] : 3
      if (ga !== gb) return ga - gb
      return b.moneyCount - a.moneyCount || b.count - a.count
    })
}

const STORAGE_KEY = 'earmark.smsSenders'

/** Senders ticked last time on this device, or null if never chosen. */
export function loadChosenSenders() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const list = raw ? JSON.parse(raw) : null
    return Array.isArray(list) ? list.map(String) : null
  } catch {
    return null
  }
}

export function saveChosenSenders(addresses) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...addresses]))
  } catch {
    // Remembering the choice is only a convenience.
  }
}
