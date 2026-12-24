import { useCallback, useEffect, useState } from 'react'
import { Copy, Link2, LogOut, Mail, Pencil, Share2, Trash2, UserMinus, Users } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { useAuth } from '../context/useAuth'
import { useSpace } from '../context/useSpace'
import { useToast } from '../context/toastContext'
import {
  cancelInvite,
  createInvite,
  createSharedProfile,
  deleteSharedProfile,
  emailInvite,
  importSummary,
  inviteLink,
  listMembers,
  listProfileInvites,
  memberLabel,
  removeMember,
  renameSharedProfile,
} from '../lib/sharedProfiles'
import SharedImportForm from '../components/SharedImportForm'
import SharedBudgetEditor from '../components/SharedBudgetEditor'
import SettleUpCard from '../components/SettleUpCard'
import SharedActivity from '../components/SharedActivity'
import { Btn, Card, EmptyState, SectionTitle, Spinner } from '../components/UI'
import { confirmAction, askText } from '../lib/confirm'

function inviteMessage(profileName, link) {
  return `Join "${profileName}" on Earmark so we can track our spending together: ${link}`
}

async function shareInvite(profileName, token, toast) {
  const link = inviteLink(token)
  const text = inviteMessage(profileName, link)
  if (navigator.share) {
    try {
      await navigator.share({ title: `Join ${profileName}`, text })
      return
    } catch (err) {
      if (err?.name === 'AbortError') return
    }
  }
  try {
    await navigator.clipboard.writeText(link)
    toast('Invite link copied')
  } catch {
    window.prompt('Copy this invite link', link)
  }
}

function mailtoInvite(profileName, invite) {
  const link = inviteLink(invite.token)
  window.location.href = `mailto:${encodeURIComponent(invite.email)}?subject=${encodeURIComponent(
    `Join ${profileName} on Earmark`,
  )}&body=${encodeURIComponent(inviteMessage(profileName, link))}`
}

/** Email the invite from the server; if email isn't set up, offer the person's own mail app. */
async function sendInviteEmail(profileName, invite, toast) {
  try {
    const result = await emailInvite(invite.id)
    if (result.sent) {
      toast(`Invite emailed to ${invite.email}`)
      return
    }
  } catch (err) {
    toast({ tone: 'error', message: err.message })
  }
  toast({
    message: `Invited ${invite.email}. They'll see it when they sign in to Earmark.`,
    action: { label: 'Email them', onClick: () => mailtoInvite(profileName, invite) },
  })
}

function ProfileDetails({ profile, onChanged }) {
  const { user } = useAuth()
  const { activeSpaceId, setActiveSpaceId } = useSpace()
  const toast = useToast()
  const [members, setMembers] = useState(null)
  const [invites, setInvites] = useState([])
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [showImport, setShowImport] = useState(false)

  const isOwner = profile.shared_profile_members?.some((m) => m.user_id === user.id && m.role === 'owner')
  const active = activeSpaceId === profile.id

  const load = useCallback(async () => {
    try {
      const [m, i] = await Promise.all([listMembers(profile.id), listProfileInvites(profile.id)])
      setMembers(m)
      setInvites(i)
    } catch (err) {
      setError(err.message)
      setMembers([])
    }
  }, [profile.id])

  useEffect(() => {
    void Promise.resolve().then(() => load())
  }, [load])

  const run = async (key, fn) => {
    setBusy(key)
    setError('')
    try {
      await fn()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }

  const inviteByEmail = () =>
    run('email', async () => {
      const clean = email.trim()
      if (!clean) throw new Error('Enter their email address')
      const invite = await createInvite(profile.id, clean)
      setEmail('')
      await load()
      await sendInviteEmail(profile.name, invite, toast)
    })

  const inviteByLink = () =>
    run('link', async () => {
      const invite = await createInvite(profile.id, null)
      await load()
      await shareInvite(profile.name, invite.token, toast)
    })

  const leave = async () => {
    const others = (members || []).filter((m) => m.user_id !== user.id).length
    const message = others
      ? 'Entries you logged in it come back to your personal list; the others keep theirs.'
      : "You're the only member, so it will be deleted. Your entries come back to your personal list."
    if (!(await confirmAction({ title: `Leave ${profile.name}?`, message, confirmLabel: 'Leave', danger: true }))) return
    void run('leave', async () => {
      await removeMember(profile.id, user.id)
      if (active) setActiveSpaceId(null)
      await onChanged()
      toast(`Left ${profile.name}`)
    })
  }

  const kick = async (member) => {
    const ok = await confirmAction({
      title: `Remove ${memberLabel(member)}?`,
      message: `They leave ${profile.name}. Entries they logged go back to their personal list.`,
      confirmLabel: 'Remove',
      danger: true,
    })
    if (!ok) return
    void run(`kick:${member.user_id}`, async () => {
      await removeMember(profile.id, member.user_id)
      await load()
      await onChanged()
    })
  }

  const rename = async () => {
    const name = await askText({ title: `Rename ${profile.name}`, initial: profile.name, placeholder: 'e.g. Home, Family, Flatmates' })
    if (!name || name === profile.name) return
    void run('rename', async () => {
      await renameSharedProfile(profile.id, name)
      await onChanged()
    })
  }

  const remove = async () => {
    const ok = await confirmAction({
      title: `Delete ${profile.name} for everyone?`,
      message: "Nothing is lost: each person's entries go back to their own personal list.",
      confirmLabel: 'Delete space',
      danger: true,
    })
    if (!ok) return
    void run('delete', async () => {
      await deleteSharedProfile(profile.id)
      if (active) setActiveSpaceId(null)
      await onChanged()
      toast(`Deleted ${profile.name}`)
    })
  }

  return (
    <div className="shared-details">
      {error && <div className="shared-error">{error}</div>}

      <SectionTitle>Members</SectionTitle>
      {members === null ? (
        <Spinner />
      ) : (
        <ul className="shared-list">
          {members.map((m) => (
            <li key={m.user_id}>
              <span className="shared-list-main">
                <strong>{m.user_id === user.id ? 'You' : memberLabel(m)}</strong>
                <span className="shared-muted">
                  {m.email}
                  {m.role === 'owner' ? ' · Owner' : ''}
                </span>
              </span>
              {isOwner && m.user_id !== user.id && (
                <button
                  type="button"
                  className="shared-icon-btn"
                  onClick={() => kick(m)}
                  disabled={busy === `kick:${m.user_id}`}
                  aria-label={`Remove ${memberLabel(m)}`}
                  title="Remove from profile"
                >
                  <UserMinus size={16} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <SectionTitle>Invite someone</SectionTitle>
      <p className="shared-muted shared-help">
        Invite by email and they&apos;ll see it when they sign in, whether they already use Earmark or sign up with that
        address. Or make a one-time link to send any way you like.
      </p>
      <div className="shared-invite-row">
        <input
          type="email"
          placeholder="their@email.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void inviteByEmail()}
          aria-label="Email to invite"
        />
        <Btn onClick={() => void inviteByEmail()} disabled={busy === 'email'} className="shared-btn-icon">
          <Mail size={15} /> Invite
        </Btn>
      </div>
      <Btn variant="ghost" onClick={() => void inviteByLink()} disabled={busy === 'link'} className="shared-btn-icon">
        <Link2 size={15} /> {busy === 'link' ? 'Making link…' : 'Share an invite link'}
      </Btn>

      {invites.length > 0 && (
        <ul className="shared-list" style={{ marginTop: 12 }}>
          {invites.map((inv) => (
            <li key={inv.id}>
              <span className="shared-list-main">
                <strong>{inv.email || 'Invite link'}</strong>
                <span className="shared-muted">Waiting · expires {format(parseISO(inv.expires_at), 'MMM d')}</span>
              </span>
              {inv.email && (
                <button
                  type="button"
                  className="shared-icon-btn"
                  onClick={() => void run(`email:${inv.id}`, () => sendInviteEmail(profile.name, inv, toast))}
                  disabled={busy === `email:${inv.id}`}
                  aria-label={`Email the invite to ${inv.email} again`}
                  title="Email again"
                >
                  <Mail size={16} />
                </button>
              )}
              <button
                type="button"
                className="shared-icon-btn"
                onClick={() => void shareInvite(profile.name, inv.token, toast)}
                aria-label="Share invite link"
                title="Share link"
              >
                {navigator.share ? <Share2 size={16} /> : <Copy size={16} />}
              </button>
              <button
                type="button"
                className="shared-icon-btn"
                onClick={() => void run(`cancel:${inv.id}`, async () => { await cancelInvite(inv.id); await load() })}
                disabled={busy === `cancel:${inv.id}`}
                aria-label="Cancel invite"
                title="Cancel invite"
              >
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <SettleUpCard profile={profile} />

      <SectionTitle>Shared budget</SectionTitle>
      <SharedBudgetEditor key={JSON.stringify(profile.budget ?? [])} profile={profile} />

      <SectionTitle>Recent activity</SectionTitle>
      <SharedActivity
        profile={profile}
        nameOf={(id) => (id === user.id ? 'You' : memberLabel((members || []).find((m) => m.user_id === id)))}
      />

      <SectionTitle>Your existing entries</SectionTitle>
      {showImport ? (
        <SharedImportForm
          profile={profile}
          skipLabel="Cancel"
          onSkip={() => setShowImport(false)}
          onDone={(result) => {
            toast(importSummary(result))
            setShowImport(false)
          }}
        />
      ) : (
        <>
          <p className="shared-muted shared-help">
            Copy or move your personal expenses and income into {profile.name}. To share one entry, edit it and pick{' '}
            {profile.name} under &ldquo;Save to&rdquo;.
          </p>
          <Btn variant="ghost" onClick={() => setShowImport(true)}>
            Bring in my entries
          </Btn>
        </>
      )}

      <div className="shared-danger">
        {isOwner && (
          <Btn variant="ghost" size="sm" onClick={rename} disabled={Boolean(busy)} className="shared-btn-icon">
            <Pencil size={14} /> Rename
          </Btn>
        )}
        <Btn variant="ghost" size="sm" onClick={leave} disabled={Boolean(busy)} className="shared-btn-icon">
          <LogOut size={14} /> Leave
        </Btn>
        {isOwner && (
          <Btn variant="danger" size="sm" onClick={remove} disabled={Boolean(busy)} className="shared-btn-icon">
            <Trash2 size={14} /> Delete for everyone
          </Btn>
        )}
      </div>
    </div>
  )
}

export default function Shared() {
  const { profiles, loading, refresh, activeSpaceId, setActiveSpaceId } = useSpace()
  const toast = useToast()
  const [openId, setOpenId] = useState(null)
  const [name, setName] = useState('')
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')

  const expanded = openId ?? activeSpaceId ?? profiles[0]?.id ?? null

  const create = async () => {
    const clean = name.trim()
    if (!clean) {
      setError('Give it a name, like "Home" or "Trip to Jinja"')
      return
    }
    setCreating(true)
    setError('')
    try {
      const profile = await createSharedProfile(clean)
      setName('')
      await refresh()
      setOpenId(profile.id)
      toast(`Created ${profile.name}. Now invite someone.`)
    } catch (err) {
      setError(err.message)
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="page shared-page">
      <header className="page-header">
        <div>
          <h1 className="page-title">Shared</h1>
          <p className="page-subtitle">Track expenses and income together with a partner, family or housemates</p>
        </div>
      </header>

      <Card style={{ marginBottom: '1rem' }}>
        <SectionTitle>New shared profile</SectionTitle>
        <div className="shared-invite-row">
          <input
            placeholder="Home, Family, Trip to Jinja…"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void create()}
            aria-label="Shared profile name"
          />
          <Btn onClick={() => void create()} disabled={creating}>
            {creating ? 'Creating…' : 'Create'}
          </Btn>
        </div>
        {error && <div className="shared-error">{error}</div>}
      </Card>

      {loading ? (
        <Spinner />
      ) : profiles.length === 0 ? (
        <EmptyState
          icon={<Users size={28} />}
          title="Nothing shared yet"
          message="Create a shared profile and invite someone. Your personal expenses stay private; only what you add or bring into the shared profile is shared."
        />
      ) : (
        profiles.map((p) => {
          const open = expanded === p.id
          const count = p.shared_profile_members?.length ?? 1
          return (
            <Card key={p.id} style={{ marginBottom: '1rem' }} className={open ? 'shared-card-open' : undefined}>
              <div className="shared-card-head">
                <button type="button" className="record-row-main" onClick={() => setOpenId(open ? '' : p.id)} aria-expanded={open}>
                  <div style={{ fontWeight: 700, fontSize: 15 }}>{p.name}</div>
                  <div className="shared-muted">
                    {count} member{count === 1 ? '' : 's'}
                    {activeSpaceId === p.id ? ' · Viewing now' : ''}
                  </div>
                </button>
                {activeSpaceId === p.id ? (
                  <Btn variant="ghost" size="sm" onClick={() => setActiveSpaceId(null)}>
                    Back to personal
                  </Btn>
                ) : (
                  <Btn size="sm" onClick={() => setActiveSpaceId(p.id)}>
                    Open
                  </Btn>
                )}
              </div>
              {open && <ProfileDetails profile={p} onChanged={refresh} />}
            </Card>
          )
        })
      )}
    </div>
  )
}
