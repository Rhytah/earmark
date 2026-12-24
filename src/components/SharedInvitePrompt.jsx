import { useEffect, useState } from 'react'
import { Users, X } from 'lucide-react'
import { useSpace } from '../context/useSpace'
import { useToast } from '../context/toastContext'
import {
  acceptInvite,
  clearPendingInviteToken,
  declineInvite,
  importSummary,
  pendingInviteToken,
  previewInvite,
} from '../lib/sharedProfiles'
import SharedImportForm from './SharedImportForm'
import { Btn, Card } from './UI'

const DISMISSED_KEY = 'earmark:dismissed-shared-invites'

function inviterName(invite) {
  return invite.invited_by_name || invite.invited_by_email || 'Someone'
}

/**
 * Shown anywhere in the app when there's an invite to answer:
 *  - an invite link the person opened (maybe before they had an account), or
 *  - an invite sent to their email.
 * After joining, it offers to bring their existing entries in.
 */
export default function SharedInvitePrompt() {
  const { invites, refresh, setActiveSpaceId, profiles } = useSpace()
  const toast = useToast()
  const [linkInvite, setLinkInvite] = useState(null)
  const [dismissed, setDismissed] = useState(() => new Set(JSON.parse(sessionStorage.getItem(DISMISSED_KEY) || '[]')))
  const [joined, setJoined] = useState(null) // { id, name } once accepted: show the import step
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    const check = () => {
      const token = pendingInviteToken()
      if (!token) return
      previewInvite(token)
        .then((preview) => {
          if (cancelled) return
          if (!preview || preview.already_member) {
            clearPendingInviteToken()
            if (!preview) toast({ tone: 'error', message: 'That invite link has expired or was already used.' })
            return
          }
          setLinkInvite({ ...preview, token })
        })
        .catch(() => clearPendingInviteToken())
    }
    check()
    // An invite link opened while the app is already running.
    window.addEventListener('earmark:invite-captured', check)
    return () => {
      cancelled = true
      window.removeEventListener('earmark:invite-captured', check)
    }
  }, [toast])

  const emailInvite = invites.find((i) => !dismissed.has(i.id))
  const current = linkInvite
    ? { kind: 'link', profileName: linkInvite.profile_name, from: inviterName(linkInvite), token: linkInvite.token, forEmail: linkInvite.for_email }
    : emailInvite
      ? { kind: 'email', profileName: emailInvite.profile_name, from: inviterName(emailInvite), id: emailInvite.id }
      : null

  const dismiss = (id) => {
    const next = new Set(dismissed)
    next.add(id)
    setDismissed(next)
    sessionStorage.setItem(DISMISSED_KEY, JSON.stringify([...next]))
  }

  const accept = async () => {
    setBusy(true)
    setError('')
    try {
      const profileId = await acceptInvite(current.kind === 'link' ? { token: current.token } : { inviteId: current.id })
      if (current.kind === 'link') {
        clearPendingInviteToken()
        setLinkInvite(null)
      }
      await refresh()
      setJoined({ id: profileId, name: current.profileName })
    } catch (err) {
      setError(err.message)
      if (current.kind === 'link') clearPendingInviteToken()
    } finally {
      setBusy(false)
    }
  }

  const decline = async () => {
    setError('')
    if (current.kind === 'link') {
      clearPendingInviteToken()
      setLinkInvite(null)
      return
    }
    setBusy(true)
    try {
      await declineInvite(current.id)
      await refresh()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const finish = (switchTo) => {
    if (switchTo) setActiveSpaceId(joined.id)
    setJoined(null)
  }

  if (joined) {
    const profile = profiles.find((p) => p.id === joined.id) ?? { id: joined.id, name: joined.name }
    return (
      <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={`Joined ${joined.name}`}>
        <Card className="modal-card">
          <div className="shared-modal-head">
            <span>
              <Users size={18} /> You joined {joined.name}
            </span>
            <button type="button" className="shared-icon-btn" onClick={() => finish(true)} aria-label="Close">
              <X size={18} />
            </button>
          </div>
          <p className="shared-lead">
            Want to bring any of your existing entries in? You can also do this later from the Shared page, or share single
            entries as you go.
          </p>
          <SharedImportForm
            profile={profile}
            onDone={(result) => {
              toast(importSummary(result))
              finish(true)
            }}
            onSkip={() => finish(true)}
          />
        </Card>
      </div>
    )
  }

  if (!current) return null

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Shared profile invite">
      <Card className="modal-card">
        <div className="shared-modal-head">
          <span>
            <Users size={18} /> Join {current.profileName}?
          </span>
          {current.kind === 'email' && (
            <button type="button" className="shared-icon-btn" onClick={() => dismiss(current.id)} aria-label="Decide later">
              <X size={18} />
            </button>
          )}
        </div>
        <p className="shared-lead">
          <strong>{current.from}</strong> invited you to share expenses and income in <strong>{current.profileName}</strong>.
          Everyone in it can see, add and edit its entries. Your personal entries stay private unless you choose to bring them
          in.
        </p>
        {current.forEmail && <p className="form-note">This invite is for {current.forEmail}.</p>}
        {error && <div className="shared-error">{error}</div>}
        <div className="shared-actions">
          <Btn onClick={() => void accept()} disabled={busy}>
            {busy ? 'Joining…' : 'Join'}
          </Btn>
          <Btn variant="ghost" onClick={() => void decline()} disabled={busy}>
            Decline
          </Btn>
        </div>
      </Card>
    </div>
  )
}
