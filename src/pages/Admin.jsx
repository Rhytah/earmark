import { useCallback, useEffect, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { RefreshCw } from 'lucide-react'
import { Badge, Btn, Card, EmptyState, MetricCard, SectionTitle, Spinner } from '../components/UI'
import {
  fetchAdminStats,
  fetchAdminUsers,
  fetchAuditLog,
  runAdminAction,
  setUserAiLimit,
} from '../lib/adminService'
import { confirmAction } from '../lib/confirm'

const PAGE_SIZE = 50

function fmtDate(value) {
  if (!value) return '—'
  try {
    return format(parseISO(value), 'd MMM yyyy, HH:mm')
  } catch {
    return '—'
  }
}

const isSuspended = (u) => Boolean(u.banned_until && new Date(u.banned_until) > new Date())

function AiLimitEditor({ user, onDone }) {
  const [value, setValue] = useState(user.ai_daily_limit ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const save = async (clearToday) => {
    setBusy(true)
    setError('')
    try {
      const trimmed = String(value).trim()
      const limit = trimmed === '' ? null : Number(trimmed)
      if (limit !== null && (!Number.isInteger(limit) || limit < 0 || limit > 10000)) {
        throw new Error('Limit must be a whole number from 0 to 10000, or empty for the default.')
      }
      await setUserAiLimit(user.user_id, limit, clearToday)
      onDone()
    } catch (e) {
      setError(e?.message || 'Could not update the limit.')
      setBusy(false)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
      <label style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>
        Daily AI scan limit (empty = app default)
      </label>
      <input
        type="number"
        min={0}
        max={10000}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        style={{ maxWidth: 160 }}
        disabled={busy}
      />
      {error && <p style={{ fontSize: 13, color: 'var(--red)', margin: 0 }}>{error}</p>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <Btn size="sm" onClick={() => void save(false)} disabled={busy}>Save limit</Btn>
        <Btn size="sm" variant="ghost" onClick={() => void save(true)} disabled={busy}>
          Save + reset today&apos;s count
        </Btn>
      </div>
    </div>
  )
}

function DeleteUserConfirm({ user, onDone, onCancel }) {
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const matches = typed.trim().toLowerCase() === String(user.email || '').toLowerCase()

  const run = async () => {
    setBusy(true)
    setError('')
    try {
      await runAdminAction('delete', user.user_id, typed.trim())
      onDone()
    } catch (e) {
      setError(e?.message || 'Could not delete this user.')
      setBusy(false)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
      <p style={{ fontSize: 13, color: 'var(--red)', margin: 0 }}>
        Permanently deletes this account, all its records and files. This can&apos;t be undone.
      </p>
      <label style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>
        Type {user.email} to confirm
      </label>
      <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" disabled={busy} />
      {error && <p style={{ fontSize: 13, color: 'var(--red)', margin: 0 }}>{error}</p>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <Btn size="sm" variant="danger" onClick={() => void run()} disabled={!matches || busy}>
          {busy ? 'Deleting…' : 'Delete account'}
        </Btn>
        <Btn size="sm" variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Btn>
      </div>
    </div>
  )
}

function UserRow({ user, canAct, currentUserId, onChanged }) {
  const [panel, setPanel] = useState(null) // 'limit' | 'delete' | null
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const suspended = isSuspended(user)
  const protectedUser = Boolean(user.admin_role) || user.user_id === currentUserId

  const toggleSuspend = async () => {
    const action = suspended ? 'unsuspend' : 'suspend'
    if (
      action === 'suspend' &&
      !(await confirmAction({ title: `Suspend ${user.email}?`, message: "They won't be able to sign in.", confirmLabel: 'Suspend', danger: true }))
    )
      return
    setBusy(true)
    setError('')
    try {
      await runAdminAction(action, user.user_id)
      onChanged()
    } catch (e) {
      setError(e?.message || `Could not ${action}.`)
    } finally {
      setBusy(false)
    }
  }

  const done = () => {
    setPanel(null)
    onChanged()
  }

  const counts = [
    ['expenses', user.expenses_count],
    ['income', user.income_count],
    ['tracker logs', user.tracker_logs_count],
    ['investments', user.investments_count],
    ['policies', user.policies_count],
    ['files', user.files_count],
  ]

  return (
    <Card style={{ marginBottom: '0.75rem' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        <strong style={{ fontSize: 15, wordBreak: 'break-all' }}>{user.email || '(no email)'}</strong>
        {suspended && <Badge color="var(--red)">Suspended</Badge>}
        {user.admin_role && <Badge>{user.admin_role}</Badge>}
        {user.user_id === currentUserId && <Badge color="var(--green)">You</Badge>}
      </div>
      <p style={{ fontSize: 13, color: 'var(--muted)', margin: '6px 0' }}>
        Joined {fmtDate(user.created_at)} · Last sign-in {fmtDate(user.last_sign_in_at)}
      </p>
      <p style={{ fontSize: 13, margin: '6px 0' }}>
        {counts.map(([label, n]) => `${Number(n || 0)} ${label}`).join(' · ')}
      </p>
      <p style={{ fontSize: 13, margin: '6px 0' }}>
        AI scans today: {user.ai_scans_today}
        {user.ai_daily_limit != null ? ` / custom limit ${user.ai_daily_limit}` : ' (default limit)'}
      </p>

      {canAct && !protectedUser && (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
            <Btn size="sm" variant="ghost" onClick={() => void toggleSuspend()} disabled={busy}>
              {suspended ? 'Unsuspend' : 'Suspend'}
            </Btn>
            <Btn size="sm" variant="ghost" onClick={() => setPanel(panel === 'limit' ? null : 'limit')} disabled={busy}>
              AI limit
            </Btn>
            <Btn size="sm" variant="danger" onClick={() => setPanel(panel === 'delete' ? null : 'delete')} disabled={busy}>
              Delete…
            </Btn>
          </div>
          {error && <p style={{ fontSize: 13, color: 'var(--red)', margin: '8px 0 0' }}>{error}</p>}
          {panel === 'limit' && <AiLimitEditor user={user} onDone={done} />}
          {panel === 'delete' && <DeleteUserConfirm user={user} onDone={done} onCancel={() => setPanel(null)} />}
        </>
      )}
      {canAct && protectedUser && (
        <p style={{ fontSize: 12, color: 'var(--muted)', margin: '8px 0 0' }}>
          Admin accounts can&apos;t be changed from the portal.
        </p>
      )}
    </Card>
  )
}

export default function Admin({ role, currentUserId }) {
  const canAct = role === 'admin'
  const [stats, setStats] = useState(null)
  const [users, setUsers] = useState([])
  const [total, setTotal] = useState(0)
  const [audit, setAudit] = useState([])
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [s, u, a] = await Promise.all([
        fetchAdminStats(),
        fetchAdminUsers({ search: query, limit: PAGE_SIZE, offset: page * PAGE_SIZE }),
        fetchAuditLog(30),
      ])
      setStats(s)
      setUsers(u.users)
      setTotal(u.total)
      setAudit(a)
    } catch (e) {
      setError(e?.message || 'Could not load admin data.')
    } finally {
      setLoading(false)
    }
  }, [query, page])

  useEffect(() => {
    void Promise.resolve().then(() => load())
  }, [load])

  const submitSearch = (e) => {
    e.preventDefault()
    setPage(0)
    setQuery(search.trim())
  }

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1 className="page-title">Admin</h1>
          <p className="page-subtitle">
            Accounts and usage. Users&apos; amounts, descriptions and files are never shown here.
            {!canAct && ' You have view-only access.'}
          </p>
        </div>
        <Btn variant="ghost" size="sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw size={14} style={{ marginRight: 6, verticalAlign: '-2px' }} />
          Refresh
        </Btn>
      </header>

      {error && <p style={{ color: 'var(--red)', fontSize: 14 }}>{error}</p>}

      {stats && (
        <div className="metric-grid">
          <MetricCard prefix="" label="Users" value={stats.users_total} sub={`${stats.suspended} suspended`} />
          <MetricCard prefix="" label="Sign-ups (7d)" value={stats.signups_7d} sub={`${stats.signups_30d} in 30 days`} />
          <MetricCard prefix="" label="Active (7d)" value={stats.active_7d} sub="Signed in this week" />
          <MetricCard prefix="" label="AI scans today" value={stats.ai_scans_today} sub={`${stats.ai_scans_30d} in 30 days`} />
        </div>
      )}

      <Card style={{ marginBottom: '1rem' }}>
        <form onSubmit={submitSearch} style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <input
            type="search"
            placeholder="Search by email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ flex: '1 1 220px' }}
          />
          <Btn type="submit" size="sm">Search</Btn>
        </form>
      </Card>

      <SectionTitle>Users ({total})</SectionTitle>
      {loading ? (
        <Spinner />
      ) : users.length === 0 ? (
        <EmptyState message="No users match." />
      ) : (
        users.map((u) => (
          <UserRow key={u.user_id} user={u} canAct={canAct} currentUserId={currentUserId} onChanged={() => void load()} />
        ))
      )}

      {pages > 1 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '0.5rem 0 1.5rem' }}>
          <Btn size="sm" variant="ghost" onClick={() => setPage((p) => p - 1)} disabled={page === 0 || loading}>
            Previous
          </Btn>
          <span style={{ fontSize: 13 }}>Page {page + 1} of {pages}</span>
          <Btn size="sm" variant="ghost" onClick={() => setPage((p) => p + 1)} disabled={page + 1 >= pages || loading}>
            Next
          </Btn>
        </div>
      )}

      <SectionTitle style={{ marginTop: '1.5rem' }}>Recent admin actions</SectionTitle>
      <Card>
        {audit.length === 0 ? (
          <p style={{ fontSize: 14, color: 'var(--muted)', margin: 0 }}>No admin actions yet.</p>
        ) : (
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {audit.map((a) => (
              <li key={a.id} style={{ fontSize: 13 }}>
                <span style={{ color: 'var(--muted)' }}>{fmtDate(a.created_at)}</span>{' '}
                <strong>{a.admin_email || a.admin_id}</strong> · {a.action.replace(/_/g, ' ')} ·{' '}
                {a.target_email || a.target_user_id}
                {a.result !== 'done' && (
                  <Badge color={a.result === 'failed' ? 'var(--red)' : 'var(--muted)'}>{a.result}</Badge>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
