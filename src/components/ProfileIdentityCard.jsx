import { useState } from 'react'
import { Link } from 'react-router-dom'
import { format, parseISO } from 'date-fns'
import { Check, KeyRound, LogOut, Pencil, Settings, X } from 'lucide-react'
import { Badge, Btn, Card } from './UI'
import { useAuth } from '../context/useAuth'
import { supabase } from '../lib/supabase'
import { useAdminRole } from '../lib/adminService'
import { displayNameOf } from '../lib/userDisplay'

const MAX_NAME = 60

function initialsOf(name, email) {
  const source = name || String(email || '').split('@')[0]
  const parts = source.split(/[\s._-]+/).filter(Boolean)
  const letters = parts.length >= 2 ? parts[0][0] + parts[1][0] : source.slice(0, 2)
  return letters.toUpperCase() || '?'
}

function fmtDate(value, pattern = 'd MMMM yyyy') {
  if (!value) return null
  try {
    return format(parseISO(value), pattern)
  } catch {
    return null
  }
}

function NameEditor({ initial, onDone }) {
  const [value, setValue] = useState(initial ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const save = async (e) => {
    e.preventDefault()
    const name = value.trim().replace(/\s+/g, ' ')
    if (name.length > MAX_NAME) {
      setError(`Keep it under ${MAX_NAME} characters.`)
      return
    }
    setBusy(true)
    setError('')
    const { error: updErr } = await supabase.auth.updateUser({ data: { display_name: name || null } })
    setBusy(false)
    if (updErr) setError(updErr.message || 'Could not save your name.')
    else onDone()
  }

  return (
    <form onSubmit={save} className="profile-id-name-form">
      <input
        autoFocus
        value={value}
        maxLength={MAX_NAME}
        placeholder="Your name"
        onChange={(e) => setValue(e.target.value)}
        disabled={busy}
        aria-label="Display name"
      />
      <Btn type="submit" size="sm" disabled={busy}>
        <Check size={14} />
      </Btn>
      <Btn size="sm" variant="ghost" onClick={onDone} disabled={busy}>
        <X size={14} />
      </Btn>
      {error && <p className="profile-id-error">{error}</p>}
    </form>
  )
}

function PasswordForm({ onDone }) {
  const { updatePassword } = useAuth()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    if (password.length < 8) return setError('Use at least 8 characters.')
    if (password !== confirm) return setError('Passwords don’t match.')
    setBusy(true)
    setError('')
    const { error: updErr } = await updatePassword(password)
    setBusy(false)
    if (updErr) return setError(updErr.message || 'Could not change your password.')
    setSaved(true)
    setPassword('')
    setConfirm('')
  }

  if (saved) {
    return (
      <div className="profile-id-panel">
        <p style={{ margin: 0, fontSize: 14, color: 'var(--green)' }}>Password changed.</p>
        <Btn size="sm" variant="ghost" onClick={onDone}>Close</Btn>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="profile-id-panel">
      <input
        type="password"
        autoComplete="new-password"
        placeholder="New password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        disabled={busy}
      />
      <input
        type="password"
        autoComplete="new-password"
        placeholder="Confirm new password"
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
        disabled={busy}
      />
      {error && <p className="profile-id-error">{error}</p>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Btn type="submit" size="sm" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</Btn>
        <Btn size="sm" variant="ghost" onClick={onDone} disabled={busy}>Cancel</Btn>
      </div>
    </form>
  )
}

export default function ProfileIdentityCard() {
  const { user, signOut } = useAuth()
  const { role } = useAdminRole(user?.id)
  const [editingName, setEditingName] = useState(false)
  const [panel, setPanel] = useState(null) // 'password' | null

  if (!user) return null

  const name = displayNameOf(user)
  const email = user.email ?? ''
  const verified = Boolean(user.email_confirmed_at || user.confirmed_at)
  const memberSince = fmtDate(user.created_at)
  const lastSignIn = fmtDate(user.last_sign_in_at, 'd MMM yyyy, HH:mm')

  return (
    <Card className="profile-id-card">
      <div className="profile-id-main">
        <div className="profile-id-avatar" aria-hidden="true">{initialsOf(name, email)}</div>
        <div className="profile-id-text">
          {editingName ? (
            <NameEditor initial={name} onDone={() => setEditingName(false)} />
          ) : (
            <div className="profile-id-name-row">
              <h2 className="profile-id-name">{name || 'Add your name'}</h2>
              <button
                type="button"
                className="profile-id-icon-btn"
                onClick={() => setEditingName(true)}
                aria-label={name ? 'Edit name' : 'Add your name'}
                title={name ? 'Edit name' : 'Add your name'}
              >
                <Pencil size={14} />
              </button>
            </div>
          )}
          <div className="profile-id-email">{email}</div>
          <div className="profile-id-badges">
            {verified ? <Badge color="var(--green)">Email verified</Badge> : <Badge color="var(--amber)">Email not verified</Badge>}
            {role && <Badge>{role === 'admin' ? 'Admin' : 'Admin (view only)'}</Badge>}
          </div>
        </div>
      </div>

      <dl className="profile-id-facts">
        {memberSince && (
          <div>
            <dt>Member since</dt>
            <dd>{memberSince}</dd>
          </div>
        )}
        {lastSignIn && (
          <div>
            <dt>Last sign-in</dt>
            <dd>{lastSignIn}</dd>
          </div>
        )}
      </dl>

      <div className="profile-id-actions">
        <Btn size="sm" variant="ghost" onClick={() => setPanel(panel === 'password' ? null : 'password')}>
          <KeyRound size={14} style={{ marginRight: 6, verticalAlign: '-2px' }} />
          Change password
        </Btn>
        <Link to="/settings" className="ui-btn profile-id-link">
          <Settings size={14} style={{ marginRight: 6, verticalAlign: '-2px' }} />
          Settings
        </Link>
        <Btn size="sm" variant="ghost" onClick={() => void signOut()}>
          <LogOut size={14} style={{ marginRight: 6, verticalAlign: '-2px' }} />
          Sign out
        </Btn>
      </div>

      {panel === 'password' && <PasswordForm onDone={() => setPanel(null)} />}
    </Card>
  )
}
