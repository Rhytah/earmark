import { useState } from 'react'
import { RefreshCw, Trash2 } from 'lucide-react'
import { usePersonalSettings } from '../context/usePersonalSettings'
import { useToast } from '../context/toastContext'
import { CURRENCY_SUGGESTIONS, normalizeCurrencies, ratesFromUgxBase } from '../lib/currency'
import { Btn } from './UI'

// Free, keyless daily rates. Only the list of currency codes is requested; nothing about you is sent.
const RATES_URL = 'https://open.er-api.com/v6/latest/UGX'

/** Currencies you spend or earn in, with how many UGX one unit is worth. */
export default function CurrencySettings() {
  const { settings, saveSettings } = usePersonalSettings()
  const toast = useToast()
  const list = normalizeCurrencies(settings.currencies)
  const [code, setCode] = useState('')
  const [rate, setRate] = useState('')
  const [busy, setBusy] = useState(false)

  const save = async (next, message) => {
    setBusy(true)
    const { error } = await saveSettings({ ...settings, currencies: normalizeCurrencies(next) })
    setBusy(false)
    if (error) toast({ tone: 'error', message: `Couldn't save: ${error.message}` })
    else if (message) toast(message)
  }

  const add = () => {
    const c = code.trim().toUpperCase()
    const r = Number(rate)
    if (!/^[A-Z]{3}$/.test(c)) return toast({ tone: 'error', message: 'Use a 3-letter code like USD or KES' })
    if (c === 'UGX') return toast({ tone: 'error', message: 'UGX is already your home currency' })
    if (!(r > 0)) return toast({ tone: 'error', message: 'Enter how many UGX one unit is worth' })
    setCode('')
    setRate('')
    void save([...list.filter((x) => x.code !== c), { code: c, rate: r, updated_at: new Date().toISOString() }], `Added ${c}`)
  }

  const fetchRates = async () => {
    setBusy(true)
    try {
      const res = await fetch(RATES_URL)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const fresh = ratesFromUgxBase(await res.json(), list.map((c) => c.code))
      const now = new Date().toISOString()
      const next = list.map((c) => (fresh[c.code] ? { ...c, rate: fresh[c.code], updated_at: now } : c))
      setBusy(false)
      await save(next, `Updated ${Object.keys(fresh).length} rate${Object.keys(fresh).length === 1 ? '' : 's'}`)
    } catch (err) {
      setBusy(false)
      toast({ tone: 'error', message: `Couldn't get today's rates (${err.message}). Enter them by hand.` })
    }
  }

  return (
    <div className="sms-rules">
      <p className="shared-muted shared-help" style={{ margin: 0 }}>
        Log expenses and income in these too. Everything is converted to UGX with the rate below when you save, and the
        original amount is kept on the entry.
      </p>
      {list.length > 0 && (
        <ul className="shared-list">
          {list.map((c) => (
            <li key={c.code}>
              <span className="shared-list-main">
                <strong>1 {c.code} = UGX</strong>
              </span>
              <input
                type="number"
                min={0}
                step="any"
                defaultValue={c.rate}
                key={`${c.code}-${c.rate}`}
                onBlur={(e) => {
                  const r = Number(e.target.value)
                  if (r > 0 && r !== c.rate) {
                    void save(list.map((x) => (x.code === c.code ? { ...x, rate: r, updated_at: new Date().toISOString() } : x)))
                  }
                }}
                aria-label={`UGX per ${c.code}`}
                style={{ maxWidth: 140 }}
              />
              <button
                type="button"
                className="shared-icon-btn"
                onClick={() => void save(list.filter((x) => x.code !== c.code), `Removed ${c.code}`)}
                aria-label={`Remove ${c.code}`}
                disabled={busy}
              >
                <Trash2 size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="shared-invite-row">
        <input
          list="currency-suggestions"
          value={code}
          maxLength={3}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="USD"
          aria-label="Currency code"
          style={{ maxWidth: 100 }}
        />
        <datalist id="currency-suggestions">
          {CURRENCY_SUGGESTIONS.filter((c) => !list.some((x) => x.code === c)).map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <input
          type="number"
          min={0}
          step="any"
          value={rate}
          onChange={(e) => setRate(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
          placeholder="UGX per unit, e.g. 3700"
          aria-label="UGX per unit"
        />
        <Btn variant="ghost" onClick={add} disabled={busy}>Add</Btn>
      </div>
      {list.length > 0 && (
        <button type="button" className="inline-link" onClick={() => void fetchRates()} disabled={busy} style={{ alignSelf: 'flex-start' }}>
          <RefreshCw size={12} style={{ verticalAlign: '-1px' }} /> Use today&apos;s rates
        </button>
      )}
    </div>
  )
}
