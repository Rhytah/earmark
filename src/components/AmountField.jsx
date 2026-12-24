import { useAppSettings } from '../context/useAppSettings'
import { fmt } from '../lib/constants'
import { HOME_CURRENCY, normalizeCurrencies } from '../lib/currency'

/**
 * Amount input with a currency picker (when you've set up other currencies).
 * value: { amount: '20', currency: 'USD', rate: '3700' }
 */
export default function AmountField({ label = 'Amount', value, onChange }) {
  const { settings } = useAppSettings()
  const currencies = normalizeCurrencies(settings.currencies)
  // Keep an entry's own currency selectable even if it's been removed from Settings.
  const options =
    value.currency !== HOME_CURRENCY && !currencies.some((c) => c.code === value.currency)
      ? [...currencies, { code: value.currency, rate: Number(value.rate) || 0 }]
      : currencies
  const foreign = value.currency !== HOME_CURRENCY
  const converted = foreign ? Math.round((Number(value.amount) || 0) * (Number(value.rate) || 0)) : 0

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <label style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>
        {label}
        {!options.length && ' (UGX)'}
      </label>
      <div className="amount-field">
        {options.length > 0 && (
          <select
            value={value.currency}
            onChange={(e) => {
              const code = e.target.value
              const rate = options.find((c) => c.code === code)?.rate ?? ''
              onChange({ ...value, currency: code, rate: code === HOME_CURRENCY ? '' : String(rate) })
            }}
            aria-label="Currency"
          >
            <option value={HOME_CURRENCY}>UGX</option>
            {options.map((c) => (
              <option key={c.code} value={c.code}>{c.code}</option>
            ))}
          </select>
        )}
        <input
          type="number"
          step="any"
          min={0}
          placeholder="0"
          value={value.amount}
          onChange={(e) => onChange({ ...value, amount: e.target.value })}
          aria-label={`${label} in ${value.currency}`}
        />
      </div>
      {foreign && (
        <div className="amount-field-fx">
          ≈ UGX {fmt(converted)} at
          <input
            type="number"
            step="any"
            min={0}
            value={value.rate}
            onChange={(e) => onChange({ ...value, rate: e.target.value })}
            aria-label={`UGX per ${value.currency}`}
          />
          UGX per {value.currency}
        </div>
      )}
    </div>
  )
}
