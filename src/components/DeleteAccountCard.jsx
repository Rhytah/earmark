import { useState } from 'react'
import { Btn, Card, SectionTitle } from './UI'
import { deleteAccount } from '../lib/accountService'

const fieldStyle = { display: 'flex', flexDirection: 'column', gap: 6, maxWidth: 360 }
const labelStyle = { fontSize: 12, color: 'var(--muted)', fontWeight: 600 }

export default function DeleteAccountCard() {
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [confirmText, setConfirmText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const canDelete = password.length > 0 && confirmText === 'DELETE' && !busy

  const close = () => {
    setOpen(false)
    setPassword('')
    setConfirmText('')
    setError('')
  }

  const handleDelete = async (e) => {
    e.preventDefault()
    if (!canDelete) return
    setBusy(true)
    setError('')
    try {
      await deleteAccount(password)
      // Signing out sends the app back to the login screen.
    } catch (err) {
      setError(err?.message || 'Could not delete your account.')
      setBusy(false)
    }
  }

  return (
    <Card style={{ marginTop: '2rem', border: '1px solid var(--red)' }}>
      <SectionTitle>Delete account</SectionTitle>
      <p style={{ fontSize: 14, color: 'var(--muted)', marginBottom: 12 }}>
        Permanently deletes your account and everything in it: expenses, income, trackers, investments,
        insurance policies, receipts and documents. This can't be undone.
      </p>

      {!open ? (
        <Btn variant="danger" onClick={() => setOpen(true)}>
          Delete my account…
        </Btn>
      ) : (
        <form onSubmit={handleDelete} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={fieldStyle}>
            <label style={labelStyle} htmlFor="delete-account-password">Your password</label>
            <input
              id="delete-account-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={busy}
            />
          </div>
          <div style={fieldStyle}>
            <label style={labelStyle} htmlFor="delete-account-confirm">Type DELETE to confirm</label>
            <input
              id="delete-account-confirm"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              autoComplete="off"
              disabled={busy}
            />
          </div>
          {error && <p style={{ fontSize: 14, color: 'var(--red)', margin: 0 }}>{error}</p>}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <Btn type="submit" variant="danger" disabled={!canDelete}>
              {busy ? 'Deleting…' : 'Permanently delete account'}
            </Btn>
            <Btn variant="ghost" onClick={close} disabled={busy}>
              Cancel
            </Btn>
          </div>
        </form>
      )}
    </Card>
  )
}
