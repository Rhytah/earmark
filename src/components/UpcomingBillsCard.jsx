import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarClock } from 'lucide-react'
import { useSpace } from '../context/useSpace'
import { groupBills, listRecurring } from '../lib/recurring'
import BillRow from './BillRow'
import { Card, SectionTitle } from './UI'

/** Dashboard: bills overdue or inside their reminder window. Hidden when there are none. */
export default function UpcomingBillsCard() {
  const { activeSpaceId } = useSpace()
  const [items, setItems] = useState([])

  const load = useCallback(async () => {
    try {
      setItems(await listRecurring(activeSpaceId))
    } catch {
      setItems([]) // table missing before the migration runs: just hide the card
    }
  }, [activeSpaceId])

  useEffect(() => {
    void Promise.resolve().then(() => load())
    const reload = () => void load()
    window.addEventListener('earmark:recurring-changed', reload)
    return () => window.removeEventListener('earmark:recurring-changed', reload)
  }, [load])

  const due = useMemo(() => {
    const g = groupBills(items)
    return [...g.overdue, ...g.soon].filter((i) => !i.auto_log || i.days < 0)
  }, [items])

  if (!due.length) return null
  return (
    <Card style={{ marginBottom: '1rem', padding: 0, overflow: 'hidden' }}>
      <div style={{ padding: '14px 16px 4px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <SectionTitle style={{ marginBottom: 0 }}>
          <CalendarClock size={15} style={{ verticalAlign: '-2px', marginRight: 6 }} />
          Bills due
        </SectionTitle>
        <Link to="/bills" className="inline-link">All bills</Link>
      </div>
      {due.map((item, i) => (
        <div key={item.id} style={{ borderTop: i ? '1px solid var(--border)' : 'none' }}>
          <BillRow item={item} />
        </div>
      ))}
    </Card>
  )
}
