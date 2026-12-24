import { useState } from 'react'
import { ArrowLeftRight, X, Zap } from 'lucide-react'
import { usePersonalSettings } from '../context/usePersonalSettings'
import { useToast } from '../context/toastContext'
import { canReadSmsInbox } from '../lib/native'
import { AUTO_SENDER_CHOICES, normalizeSmsAutomation } from '../lib/smsAutomation'
import { Btn } from './UI'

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

      {canReadSmsInbox && (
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
