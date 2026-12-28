import { useState } from 'react'
import { ChevronDown, ChevronUp, PiggyBank, Pencil, Plus, Trash2, X } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { useAuth } from '../context/useAuth'
import { useSpace } from '../context/useSpace'
import { useToast } from '../context/toastContext'
import { fmt } from '../lib/constants'
import { GOAL_STATUS, goalProgress } from '../lib/savingsProgress'
import { deleteContribution, deleteSavingsGoal, saveSavingsGoal } from '../lib/savingsGoals'
import { useSavingsGoals } from '../lib/useSavingsGoals'
import SetAsideSheet from './SetAsideSheet'
import SpaceSelect from './SpaceSelect'
import { Badge, Btn, Card, EmptyState, ProgressBar, Spinner } from './UI'
import { confirmAction } from '../lib/confirm'

function GoalForm({ initial, onClose, onSaved }) {
  const { user } = useAuth()
  const { activeSpaceId } = useSpace()
  const editing = Boolean(initial)
  const [form, setForm] = useState(() => ({
    name: initial?.name ?? '',
    target: initial ? String(initial.target) : '',
    target_date: initial?.target_date ?? '',
    color: initial?.color ?? '#3dbe7a',
    archived: initial?.archived ?? false,
    shared_profile_id: editing ? initial.shared_profile_id : activeSpaceId,
  }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))
  const canMove = !editing || initial.user_id === user?.id

  const submit = async () => {
    const target = Number(form.target)
    if (!form.name.trim()) return setError('Name your goal, like "School fees" or "New phone"')
    if (!target || target <= 0) return setError('Enter a target above 0')
    setBusy(true)
    setError('')
    try {
      const fields = {
        name: form.name.trim(),
        target,
        target_date: form.target_date || null,
        color: form.color,
        archived: form.archived,
      }
      if (canMove) fields.shared_profile_id = form.shared_profile_id
      await saveSavingsGoal(editing ? { id: initial.id, ...fields } : fields)
      onSaved(editing ? 'Goal saved' : `Created ${fields.name}`)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  const field = (label, children) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <label style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>{label}</label>
      {children}
    </div>
  )

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={editing ? 'Edit goal' : 'New savings goal'}>
      <Card className="modal-card">
        <div className="shared-modal-head">
          <span>{editing ? 'Edit goal' : 'New savings goal'}</span>
          <button type="button" className="shared-icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {field('Name', <input value={form.name} maxLength={120} onChange={(e) => set('name', e.target.value)} placeholder="School fees, new phone, trip to Zanzibar…" />)}
          {field('Target (UGX)', <input type="number" min={0} value={form.target} onChange={(e) => set('target', e.target.value)} placeholder="2000000" />)}
          {field('By (optional)', <input type="date" value={form.target_date} onChange={(e) => set('target_date', e.target.value)} />)}
          {field('Colour', <input type="color" value={form.color} onChange={(e) => set('color', e.target.value)} style={{ height: 42, padding: 4 }} />)}
          {editing && (
            <label className="shared-checks">
              <span>
                <input type="checkbox" checked={form.archived} onChange={(e) => set('archived', e.target.checked)} /> Archived
              </span>
            </label>
          )}
          {canMove && <SpaceSelect value={form.shared_profile_id} onChange={(v) => set('shared_profile_id', v)} label="Whose goal" />}
          {error && <div className="shared-error">{error}</div>}
          <Btn onClick={() => void submit()} disabled={busy}>{busy ? 'Saving…' : editing ? 'Save' : 'Create goal'}</Btn>
        </div>
      </Card>
    </div>
  )
}

function GoalCard({ goal, onEdit }) {
  const { user } = useAuth()
  const { activeSpaceId, memberName } = useSpace()
  const toast = useToast()
  const [sheet, setSheet] = useState(null) // null | 'in' | 'out'
  const [showHistory, setShowHistory] = useState(false)
  const p = goalProgress(goal, goal.savings_contributions)
  const status = GOAL_STATUS[p.status]
  const history = goal.savings_contributions

  const remove = async () => {
    const ok = await confirmAction({
      title: `Delete ${goal.name}?`,
      message: `Its ${history.length} contribution${history.length === 1 ? '' : 's'} go too. What you set aside goes back to Left to spend. Expenses you logged for it are kept.`,
      confirmLabel: 'Delete goal',
      danger: true,
    })
    if (!ok) return
    try {
      await deleteSavingsGoal(goal.id)
      toast(`Deleted ${goal.name}`)
    } catch (err) {
      toast({ tone: 'error', message: err.message })
    }
  }

  return (
    <Card style={{ marginBottom: '1rem', opacity: goal.archived ? 0.65 : 1 }}>
      <div className="goal-head">
        <span className="goal-dot" style={{ background: goal.color }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 15 }}>{goal.name}</div>
          <div className="shared-muted">
            UGX {fmt(p.saved)} of UGX {fmt(goal.target)}
            {goal.target_date ? ` · by ${format(parseISO(goal.target_date), 'MMM d, yyyy')}` : ''}
          </div>
        </div>
        <Badge color={status.color}>{status.label}</Badge>
        <button type="button" className="shared-icon-btn" onClick={() => onEdit(goal)} aria-label={`Edit ${goal.name}`}>
          <Pencil size={15} />
        </button>
        {goal.user_id === user?.id && (
          <button type="button" className="shared-icon-btn" onClick={() => void remove()} aria-label={`Delete ${goal.name}`}>
            <Trash2 size={15} />
          </button>
        )}
      </div>
      <div style={{ margin: '12px 0 8px' }}>
        <ProgressBar value={p.saved} max={Math.max(1, Number(goal.target))} color={goal.color} height={8} />
      </div>
      <p className="shared-muted" style={{ margin: '0 0 10px', lineHeight: 1.5 }}>
        {p.status === 'done'
          ? 'Goal reached. 🎉'
          : [
              `${p.pct}% there, UGX ${fmt(p.remaining)} to go.`,
              p.monthlyNeeded ? `Save about UGX ${fmt(p.monthlyNeeded)} a month to make it.` : '',
              p.eta ? `At your recent pace (UGX ${fmt(p.pace)}/mo) you'd get there by ${format(parseISO(`${p.eta}-01`), 'MMM yyyy')}.` : '',
            ]
              .filter(Boolean)
              .join(' ')}
      </p>
      <div style={{ display: 'flex', gap: 8 }}>
        {!goal.archived && (
          <Btn size="sm" onClick={() => setSheet('in')} className="shared-btn-icon">
            <Plus size={14} /> Set aside
          </Btn>
        )}
        {p.saved > 0 && (
          <Btn size="sm" variant="ghost" onClick={() => setSheet('out')}>Take out</Btn>
        )}
      </div>
      {sheet && <SetAsideSheet to={`goal:${goal.id}`} out={sheet === 'out'} onClose={() => setSheet(null)} />}
      {history.length > 0 && (
        <>
          <button type="button" className="sms-prompt-more" style={{ marginTop: 10 }} onClick={() => setShowHistory((v) => !v)}>
            {showHistory ? <ChevronUp size={14} /> : <ChevronDown size={14} />} {history.length} contribution{history.length === 1 ? '' : 's'}
          </button>
          {showHistory && (
            <ul className="shared-list" style={{ marginTop: 8 }}>
              {history.map((c) => (
                <li key={c.id}>
                  <span className="shared-list-main">
                    <span style={{ color: c.amount < 0 ? 'var(--red)' : undefined }}>
                      {c.amount < 0 ? '−' : '+'}UGX {fmt(Math.abs(c.amount))}
                      {activeSpaceId ? ` · ${memberName(c.user_id)}` : ''}
                    </span>
                    <span className="shared-muted">
                      {format(parseISO(c.date), 'MMM d, yyyy')}
                      {c.note ? ` · ${c.note}` : ''}
                    </span>
                  </span>
                  {(c.user_id === user?.id || goal.user_id === user?.id) && (
                    <button
                      type="button"
                      className="shared-icon-btn"
                      aria-label="Remove contribution"
                      onClick={() => void deleteContribution(c).catch((err) => toast({ tone: 'error', message: err.message }))}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Card>
  )
}

/** Goals tab: named savings goals with contributions, personal or shared. */
export default function SavingsGoals() {
  const { activeSpace } = useSpace()
  const toast = useToast()
  const { goals, loading, error } = useSavingsGoals()
  const [editing, setEditing] = useState(null) // {} new

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', gap: 12 }}>
        <p className="shared-muted" style={{ margin: 0 }}>
          {activeSpace ? `Goals you're saving toward together in ${activeSpace.name}.` : 'Named goals you save toward bit by bit.'}
        </p>
        <Btn onClick={() => setEditing({})} className="shared-btn-icon">
          <Plus size={15} /> New goal
        </Btn>
      </div>
      {error && <div className="shared-error">{error}</div>}
      {editing && (
        <GoalForm
          key={editing.id ?? 'new'}
          initial={editing.id ? editing : null}
          onClose={() => setEditing(null)}
          onSaved={(msg) => {
            setEditing(null)
            toast(msg)
          }}
        />
      )}
      {loading ? (
        <Spinner />
      ) : goals.length === 0 ? (
        <EmptyState
          icon={<PiggyBank size={28} />}
          title="No savings goals yet"
          message="School fees, a new phone, a trip, a plot of land: set a target and set money aside for it."
          action={<Btn onClick={() => setEditing({})}>Create a goal</Btn>}
        />
      ) : (
        goals.map((g) => <GoalCard key={g.id} goal={g} onEdit={setEditing} />)
      )}
    </>
  )
}
