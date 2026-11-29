import { useState } from 'react'
import { Building2, Check, ChevronDown, Smartphone, Wallet } from 'lucide-react'
import { SmsInbox } from '../lib/native'
import { SENDER_GROUP_LABEL, loadChosenSenders, rankSenders, saveChosenSenders } from '../lib/smsSenders'
import { Btn } from './UI'

const DAY_OPTIONS = [
  { value: 7, label: 'Last 7 days' },
  { value: 30, label: 'Last 30 days' },
  { value: 90, label: 'Last 3 months' },
]

function permissionMessage(e) {
  return e?.code === 'PERMISSION_DENIED'
    ? 'Earmark needs permission to read SMS. You can allow it in Settings › Apps › Earmark › Permissions, or paste messages instead.'
    : e?.message || "Couldn't read your messages."
}

function SenderIcon({ group }) {
  if (group === 'bank') return <Building2 size={16} />
  if (group === 'momo') return <Smartphone size={16} />
  return <Wallet size={16} />
}

function SenderRow({ sender, checked, onToggle }) {
  const { address, known, moneyCount, count } = sender
  return (
    <label className={`sms-sender${checked ? ' sms-sender-on' : ''}${sender.likely ? ' sms-sender-likely' : ''}`}>
      <input type="checkbox" checked={checked} onChange={onToggle} />
      <span className={`sms-sender-icon sms-sender-icon-${known?.group || 'other'}`} aria-hidden>
        <SenderIcon group={known?.group} />
      </span>
      <span className="sms-sender-text">
        <span className="sms-sender-name">{known && known.name !== 'Bank' ? known.name : address}</span>
        <span className="sms-sender-meta" title={address}>
          {moneyCount > 0
            ? `${moneyCount} money message${moneyCount === 1 ? '' : 's'}`
            : `${count} message${count === 1 ? '' : 's'}`}
        </span>
      </span>
      {known && <span className={`sms-sender-badge sms-sender-badge-${known.group}`}>{SENDER_GROUP_LABEL[known.group]}</span>}
      <span className="sms-sender-check" aria-hidden>
        {checked && <Check size={14} strokeWidth={3} />}
      </span>
    </label>
  )
}

/**
 * Android: one tap finds who sends you money messages (MTN MoMo, Airtel Money, banks),
 * ticks the likely ones, and reads only those senders' messages.
 * Calls onMessages(messages, { days, senders }) with the raw inbox messages.
 */
export default function SmsSenderPicker({ onMessages, onError }) {
  const [days, setDays] = useState(30)
  const [stage, setStage] = useState('idle') // idle | scanning | choosing | reading | done
  const [senders, setSenders] = useState([])
  const [chosen, setChosen] = useState(() => new Set())

  const findSenders = async (forDays = days) => {
    onError?.('')
    setStage('scanning')
    try {
      const since = Date.now() - forDays * 24 * 60 * 60 * 1000
      const { senders: found } = await SmsInbox.listSenders({ since })
      const ranked = rankSenders(found)
      const remembered = loadChosenSenders()
      const available = new Set(ranked.map((s) => s.address))
      const keep = remembered?.filter((a) => available.has(a)) ?? []
      setSenders(ranked)
      setChosen(new Set(keep.length ? keep : ranked.filter((s) => s.likely).map((s) => s.address)))
      setStage('choosing')
      if (!ranked.length) onError?.(`No messages from banks or mobile money in the last ${forDays} days.`)
    } catch (e) {
      setStage('idle')
      onError?.(permissionMessage(e))
    }
  }

  const readChosen = async () => {
    if (!chosen.size) return
    onError?.('')
    setStage('reading')
    try {
      const since = Date.now() - days * 24 * 60 * 60 * 1000
      const list = [...chosen]
      const { messages } = await SmsInbox.read({ since, limit: 1000, senders: list })
      saveChosenSenders(list)
      setStage('done')
      onMessages(messages || [], { days, senders: list })
    } catch (e) {
      setStage('choosing')
      onError?.(permissionMessage(e))
    }
  }

  const toggle = (address) =>
    setChosen((prev) => {
      const next = new Set(prev)
      if (next.has(address)) next.delete(address)
      else next.add(address)
      return next
    })

  const likely = senders.filter((s) => s.likely)
  const others = senders.filter((s) => !s.likely)
  const chosenNames = senders
    .filter((s) => chosen.has(s.address))
    .map((s) => (s.known && s.known.name !== 'Bank' ? s.known.name : s.address))

  const daysSelect = (
    <select
      value={days}
      onChange={(e) => {
        const next = Number(e.target.value)
        setDays(next)
        if (stage === 'choosing') void findSenders(next)
      }}
      className="sms-picker-days"
      aria-label="How far back"
    >
      {DAY_OPTIONS.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  )

  if (stage === 'idle' || stage === 'scanning') {
    return (
      <div className="sms-picker sms-picker-start">
        <div className="sms-picker-start-text">
          <strong>Import from your messages</strong>
          <span>Earmark finds your MTN MoMo, Airtel Money and bank messages so you can pick which to import.</span>
        </div>
        <div className="sms-picker-start-actions">
          <Btn onClick={() => void findSenders()} disabled={stage === 'scanning'} className="sms-picker-cta">
            <Smartphone size={16} /> {stage === 'scanning' ? 'Looking…' : 'Find money messages'}
          </Btn>
          {daysSelect}
        </div>
      </div>
    )
  }

  if (stage === 'done') {
    return (
      <div className="sms-picker sms-picker-done">
        <span>
          From <strong>{chosenNames.slice(0, 2).join(', ')}</strong>
          {chosenNames.length > 2 && ` +${chosenNames.length - 2} more`} · {DAY_OPTIONS.find((o) => o.value === days)?.label.toLowerCase()}
        </span>
        <button type="button" className="sms-picker-link" onClick={() => setStage('choosing')}>
          Change
        </button>
      </div>
    )
  }

  return (
    <div className="sms-picker">
      <div className="sms-picker-head">
        <strong>Choose who to import from</strong>
        {daysSelect}
      </div>

      {likely.length > 0 && (
        <>
          <div className="sms-picker-group">Likely money senders</div>
          <div className="sms-picker-list">
            {likely.map((s) => (
              <SenderRow key={s.address} sender={s} checked={chosen.has(s.address)} onToggle={() => toggle(s.address)} />
            ))}
          </div>
        </>
      )}

      {others.length > 0 && (
        <details className="sms-picker-others" open={!likely.length}>
          <summary>
            Other senders ({others.length}) <ChevronDown size={14} aria-hidden />
          </summary>
          <div className="sms-picker-list">
            {others.map((s) => (
              <SenderRow key={s.address} sender={s} checked={chosen.has(s.address)} onToggle={() => toggle(s.address)} />
            ))}
          </div>
        </details>
      )}

      <div className="sms-picker-foot">
        <Btn onClick={() => void readChosen()} disabled={!chosen.size || stage === 'reading'} className="sms-picker-cta">
          {stage === 'reading'
            ? 'Reading…'
            : chosen.size
              ? `Read messages from ${chosen.size} sender${chosen.size === 1 ? '' : 's'}`
              : 'Pick at least one sender'}
        </Btn>
        <span className="sms-picker-note">Only money messages from these senders are read, and nothing leaves your phone until you press Import.</span>
      </div>
    </div>
  )
}
