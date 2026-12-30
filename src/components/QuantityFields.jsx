import { UNITS } from '../lib/budgetItems'

const decimal = (text) => String(text).replace(',', '.').replace(/[^\d.]/g, '')
const label = { fontSize: 12, color: 'var(--muted)', fontWeight: 600 }

/**
 * How much was bought and what one costs. With both, the total is worked out;
 * with only a total, the price of one shows as a hint.
 * value: { qty: '2', unit: 'tray', each: '15000' }
 */
export default function QuantityFields({ value, amount, currency, onChange }) {
  const unit = UNITS.find((u) => u.id === value.unit) || UNITS[0]
  const worked = Number(value.qty) > 0 && Number(amount) > 0 ? Number(amount) / Number(value.qty) : 0
  const shown = worked && new Intl.NumberFormat('en-US', { maximumFractionDigits: currency === 'UGX' ? 0 : 2 }).format(worked)
  return (
    <div className="quantity-fields">
      <label>
        <span style={label}>Quantity (optional)</span>
        <input inputMode="decimal" placeholder="e.g. 2" value={value.qty} onChange={(e) => onChange({ qty: decimal(e.target.value) })} />
      </label>
      <label>
        <span style={label}>Measured in</span>
        <select value={unit.id} onChange={(e) => onChange({ unit: e.target.value })}>
          {UNITS.map((u) => (
            <option key={u.id} value={u.id}>{u.many}</option>
          ))}
        </select>
      </label>
      <label className="quantity-each">
        <span style={label}>Price for 1 {unit.one} ({currency}, optional)</span>
        <input
          inputMode="decimal"
          placeholder={shown || 'Fill in to work out the total'}
          value={value.each}
          onChange={(e) => onChange({ each: decimal(e.target.value) })}
        />
      </label>
    </div>
  )
}
