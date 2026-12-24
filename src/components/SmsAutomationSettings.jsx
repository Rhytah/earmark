import { useState } from 'react'
import { ArrowLeftRight, Copy, Smartphone, X, Zap } from 'lucide-react'
import { usePersonalSettings } from '../context/usePersonalSettings'
import { useToast } from '../context/toastContext'
import { canReadSmsInbox, nativePlatform } from '../lib/native'
import { AUTO_SENDER_CHOICES, normalizeSmsAutomation } from '../lib/smsAutomation'
import { Btn } from './UI'

const isIos = nativePlatform === 'ios'

/** What the Shortcuts automation opens; the two parts in brackets are Shortcuts variables. */
const SHORTCUT_URL = 'earmark://sms?text=[URL Encoded Text]&from=[URL Encoded Text 2]'

/**
 * iPhones don't let apps read messages. A Shortcuts automation can hand each new money
 * message to Earmark through an earmark://sms link instead.
 */
function IosShortcutGuide() {
  const toast = useToast()
  const copy = async () => {
    try {
      await navigator.clipboard.writeText('earmark://sms?text=')
      toast('Copied the start of the link')
    } catch {
      toast({ tone: 'error', message: 'Copy failed. Type it in by hand.' })
    }
  }
  return (
    <div className="sms-rules-block">
      <div className="sms-rules-title">
        <Smartphone size={15} /> Catch new messages on iPhone
      </div>
      <p className="shared-muted shared-help">
        iPhones don&apos;t let apps read your texts, but the Shortcuts app can pass each new MoMo or bank message to
        Earmark. Set it up once (iOS 17 or later):
      </p>
      <ol className="sms-shortcut-steps">
        <li>Open <strong>Shortcuts</strong> › <strong>Automation</strong> › <strong>+</strong> › <strong>Message</strong>.</li>
        <li>Set <strong>Message Contains</strong> to <code>UGX</code>, choose <strong>Run Immediately</strong>, then <strong>Next</strong> › <strong>New Blank Automation</strong>.</li>
        <li>Add <strong>URL Encode</strong> and set its input to <strong>Shortcut Input</strong> › <strong>Content</strong>.</li>
        <li>Add a second <strong>URL Encode</strong> with <strong>Shortcut Input</strong> › <strong>Sender</strong>.</li>
        <li>
          Add <strong>Open URLs</strong> and enter the link below, putting the two results where the brackets are:
          <code className="sms-shortcut-url">{SHORTCUT_URL}</code>
          <button type="button" className="inline-link sms-shortcut-copy" onClick={() => void copy()}>
            <Copy size={12} /> Copy start of link
          </button>
        </li>
      </ol>
      <p className="shared-muted shared-help">
        Earmark opens each time a message arrives and asks you to confirm, or adds it straight away for the senders ticked
        below.
      </p>
    </div>
  )
}

/** Own accounts (transfers aren't spending) and trusted senders (add without asking). */
export default function SmsAutomationSettings() {
  const { settings, saveSettings } = usePersonalSettings()
  const toast = useToast()
  const rules = normalizeSmsAutomation(settings.sms_automation)
  const [entry, setEntry] = useState('')
  const [busy, setBusy] = useState(false)

  const save = async (next) => {
    setBusy(true)
    const { error } = await saveSettings({ ...settings, sms_automation: normalizeSmsAutomation(next) })
    setBusy(false)
    if (error) toast({ tone: 'error', message: `Couldn't save: ${error.message}` })
  }

  const addAccount = () => {
    const v = entry.trim()
    if (!v) return
    setEntry('')
    void save({ ...rules, own_accounts: [...rules.own_accounts, v] })
  }

  const toggleSender = (name, on) =>
    void save({
      ...rules,
      auto_senders: on ? [...rules.auto_senders, name] : rules.auto_senders.filter((s) => s !== name),
    })

  return (
    <div className="sms-rules">
      <div className="sms-rules-block">
        <div className="sms-rules-title">
          <ArrowLeftRight size={15} /> Your own accounts
        </div>
        <p className="shared-muted shared-help">
          Your phone numbers, bank account numbers (the last 4 digits are enough) or your name as it appears in messages.
          Money moving between them, and Wallet ↔ Bank transfers, isn&apos;t counted as spending or income.
        </p>
        {rules.own_accounts.length > 0 && (
          <div className="sms-chips">
            {rules.own_accounts.map((a) => (
              <span key={a} className="sms-chip">
                {a}
                <button
                  type="button"
                  onClick={() => void save({ ...rules, own_accounts: rules.own_accounts.filter((x) => x !== a) })}
                  aria-label={`Remove ${a}`}
                  disabled={busy}
                >
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="shared-invite-row">
          <input
            value={entry}
            onChange={(e) => setEntry(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addAccount()}
            placeholder="0772 123456, 4321 or Amina Nakato"
            aria-label="Add one of your accounts"
            maxLength={80}
          />
          <Btn variant="ghost" onClick={addAccount} disabled={busy || !entry.trim()}>
            Add
          </Btn>
        </div>
      </div>

      {isIos && <IosShortcutGuide />}

      {(canReadSmsInbox || isIos) && (
        <div className="sms-rules-block">
          <div className="sms-rules-title">
            <Zap size={15} /> Add without asking
          </div>
          <p className="shared-muted shared-help">
            New messages from these senders are added straight away with a suggested category; tap Undo on the notice if
            one is wrong. Others still ask first.
          </p>
          <div className="shared-checks">
            {AUTO_SENDER_CHOICES.map((name) => (
              <label key={name}>
                <input
                  type="checkbox"
                  checked={rules.auto_senders.includes(name)}
                  disabled={busy}
                  onChange={(e) => toggleSender(name, e.target.checked)}
                />{' '}
                {name === 'Bank' ? 'Bank alerts' : name}
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
