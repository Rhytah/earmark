/** How much of an item is left: green, amber when it's nearly time to refill, empty when it's out. */
export default function ItemBar({ row, large = false }) {
  const color = row.state === 'low' ? 'var(--amber)' : 'var(--green)'
  return (
    <span className={`budget-bar${large ? ' budget-bar--lg' : ''}${row.state === 'out' ? ' item-bar--out' : ''}`} aria-hidden>
      <i style={{ width: `${row.pct}%`, background: color }} />
    </span>
  )
}
