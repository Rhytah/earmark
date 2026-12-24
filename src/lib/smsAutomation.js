/**
 * Rules for SMS import, kept in app_settings.sms_automation:
 *   own_accounts:  your own numbers, account digits and names. Money moving between
 *                  them is a transfer, not spending or income.
 *   auto_senders:  money senders (by name from smsSenders, e.g. "MTN MoMo") whose new
 *                  messages are added straight away instead of asking (Android).
 */

export const AUTO_SENDER_CHOICES = ['MTN MoMo', 'Airtel Money', 'Bank']

export function normalizeSmsAutomation(raw) {
  const list = (v, max) =>
    Array.isArray(v)
      ? [...new Set(v.map((x) => String(x ?? '').trim()).filter(Boolean))].slice(0, max).map((x) => x.slice(0, 80))
      : []
  return {
    own_accounts: list(raw?.own_accounts, 30),
    auto_senders: list(raw?.auto_senders, 20).filter((s) => AUTO_SENDER_CHOICES.includes(s)),
  }
}

/** Last 9 digits: "+256 772 123456" and "0772123456" match. */
function phoneTail(digits) {
  return digits.length >= 9 ? digits.slice(-9) : digits
}

/** Does this message move money to or from one of your own accounts? */
export function touchesOwnAccount(tx, ownAccounts) {
  if (!ownAccounts?.length) return false
  const text = String(tx.raw || '')
  const textDigits = text.replace(/\D/g, ' ').split(/\s+/).filter(Boolean)
  const who = String(tx.counterparty || '').toLowerCase()
  for (const entry of ownAccounts) {
    const digits = entry.replace(/\D/g, '')
    if (digits.length >= 4 && digits.length === entry.replace(/[\s+()-]/g, '').length) {
      const tail = phoneTail(digits)
      // Account numbers often show masked: "A/C ****4321": match on the last 4 too.
      if (textDigits.some((d) => phoneTail(d) === tail || (digits.length <= 6 && d.endsWith(digits)))) return true
      if (digits.length > 6 && textDigits.some((d) => d.length >= 4 && d.length < digits.length && digits.endsWith(d))) {
        return true
      }
    } else {
      const name = entry.toLowerCase().replace(/\s+/g, ' ')
      if (name.replace(/[^a-z]/g, '').length >= 3 && who && (who === name || who.includes(name))) return true
    }
  }
  return false
}

/** Wording that says the money stayed yours: wallet ↔ bank moves, savings pockets. */
export const OWN_TRANSFER_RE =
  /\b(?:wallet to bank|bank to wallet|mobile money to bank|bank to (?:mobile money|momo)|to your (?:bank|savings|mokash|wewole|xtra ?cash)\b|from your (?:bank|savings|mokash)\b|(?:to|from) (?:your )?(?:own|linked) (?:account|a\/c)|self[- ]?transfer|mokash|airtel weza)/i

/** Turn an expense/income parse into a transfer when it's between your own accounts. */
export function applyOwnAccountRule(tx, ownAccounts) {
  if (tx.kind !== 'expense' && tx.kind !== 'income') return tx
  if (OWN_TRANSFER_RE.test(tx.raw || '') || touchesOwnAccount(tx, ownAccounts)) {
    return { ...tx, kind: 'transfer', label: 'Between your accounts', ownTransfer: true }
  }
  return tx
}
