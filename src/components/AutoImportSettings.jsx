import { useEffect, useState } from 'react'
import { BellRing, Share2 } from 'lucide-react'
import { SmsInbox, SMS_LINK_PREFIX, nativePlatform } from '../lib/native'

const box = {
  border: '1px solid var(--border2)',
  borderRadius: 'var(--radius-sm)',
  padding: '10px 12px',
  background: 'var(--surface2)',
  marginBottom: 12,
  fontSize: 13,
}

function AndroidWatchToggle() {
  const [status, setStatus] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    SmsInbox.getStatus().then(setStatus).catch(() => setStatus({ watching: false }))
  }, [])

  const toggle = async (on) => {
    setBusy(true)
    setErr('')
    try {
      setStatus(on ? await SmsInbox.startWatching() : await SmsInbox.stopWatching())
    } catch (e) {
      setErr(
        e?.code === 'PERMISSION_DENIED'
          ? 'Earmark needs SMS permission for this. Allow it in Settings › Apps › Earmark › Permissions.'
          : e?.message || "Couldn't change this setting.",
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={box}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', fontWeight: 600 }}>
        <input
          type="checkbox"
          checked={Boolean(status?.watching)}
          disabled={busy || !status}
          onChange={(e) => void toggle(e.target.checked)}
          style={{ width: 'auto' }}
        />
        <BellRing size={15} /> Catch new money messages as they arrive
      </label>
      <p style={{ margin: '6px 0 0', color: 'var(--muted)', fontSize: 12, lineHeight: 1.5 }}>
        When an MTN, Airtel or bank SMS comes in, Earmark asks whether to add it. Nothing is saved until you tap Add.
      </p>
      {status?.watching && !status.notifications && (
        <p style={{ margin: '6px 0 0', color: 'var(--amber)', fontSize: 12 }}>
          Notifications are off, so you&apos;ll only see new transactions when you open Earmark.
        </p>
      )}
      {err && <p style={{ margin: '6px 0 0', color: 'var(--red)', fontSize: 12 }}>{err}</p>}
      <p style={{ margin: '8px 0 0', color: 'var(--muted)', fontSize: 12, lineHeight: 1.5 }}>
        <Share2 size={12} style={{ verticalAlign: '-2px' }} /> Or share one message: in Messages, long-press a money SMS, tap{' '}
        <strong>Share</strong>, then <strong>Add to Earmark</strong>.
      </p>
    </div>
  )
}

function IosShortcutSteps() {
  return (
    <details style={box}>
      <summary style={{ cursor: 'pointer', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
        <BellRing size={15} /> Catch new money messages automatically
      </summary>
      <p style={{ margin: '8px 0', color: 'var(--muted)', fontSize: 12, lineHeight: 1.5 }}>
        iPhone doesn&apos;t let apps read texts, but a Shortcuts automation can pass each money SMS to Earmark. Earmark
        then asks whether to add it.
      </p>
      <ol style={{ margin: 0, paddingLeft: '1.2rem', fontSize: 12, lineHeight: 1.6 }}>
        <li>Open <strong>Shortcuts</strong> › <strong>Automation</strong> › <strong>+</strong> › <strong>Message</strong>.</li>
        <li>
          Set <strong>Message Contains</strong> to <code>UGX</code>. You can also pick the sender (e.g. MTN MoMo). Choose{' '}
          <strong>Run Immediately</strong>, then <strong>Next</strong> › <strong>New Blank Automation</strong>.
        </li>
        <li>Add <strong>URL Encode</strong> and set its input to <strong>Shortcut Input</strong> (the message).</li>
        <li>
          Add <strong>Open URLs</strong> with the text <code>{SMS_LINK_PREFIX}</code> followed by the{' '}
          <strong>URL Encoded Text</strong> variable.
        </li>
        <li>Tap <strong>Done</strong>. The next money SMS will open Earmark with it ready to add.</li>
      </ol>
    </details>
  )
}

/** Auto-import setup for the native apps; nothing on the website. */
export default function AutoImportSettings() {
  if (nativePlatform === 'android') return <AndroidWatchToggle />
  if (nativePlatform === 'ios') return <IosShortcutSteps />
  return null
}
