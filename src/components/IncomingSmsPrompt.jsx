import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { X, Check, MessageSquareText, ChevronDown, ChevronUp } from 'lucide-react'
import { fmt } from '../lib/constants'
import { incomeSourceOptions } from '../lib/income'
import { useAppSettings } from '../context/useAppSettings'
import { useSpace } from '../context/useSpace'
import { useToast } from '../context/toastContext'
import { parseInboxMessages } from '../lib/smsTransactions'
import CategorySelect from './CategorySelect'
import { useCategoryMemory } from '../lib/categorySuggest'
import { INVESTMENT_KINDS, buildDraft, draftAmount, findExistingRefs, safeRef, saveDrafts, undoSavedDrafts } from '../lib/smsImport'
import { classifySender } from '../lib/smsSenders'
import { SmsInbox, canReadSmsInbox, listenForSmsLinks } from '../lib/native'
import { LINK_QUEUE_KEY } from '../lib/smsShare'
import { useAuth } from '../context/useAuth'
import { draftItem, findRepeat } from '../lib/repeats'
import { checkRepeat, useRecordedEntries } from '../lib/useRecordedEntries'
import RepeatNote from './RepeatNote'
import { Btn } from './UI'

/*
 * Pops up when a new money SMS arrives (Android) or is handed over by a link
 * (iPhone Shortcuts or Android Share → earmark://sms?text=…, or the website's /share target). The user adds it to the right log or dismisses it.
 * Also listens for a window event 'earmark:sms-incoming' ({ detail: { body, date? } }).
 */

const HANDLED_KEY = 'earmark:sms-handled'

function readJson(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null')
    return v ?? fallback
  } catch {
    return fallback
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // storage unavailable; queue still works for this session
  }
}

/** Short, stable key for a message body, so the same text isn't prompted twice. */
function bodyKey(body) {
  const s = String(body || '').replace(/\s+/g, ' ').trim()
  let h = 0
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) | 0
  return `${s.length}:${h}`
}

function markHandled(body) {
  const list = readJson(HANDLED_KEY, [])
  list.push(bodyKey(body))
  writeJson(HANDLED_KEY, list.slice(-300))
}

function wasHandled(body) {
  return readJson(HANDLED_KEY, []).includes(bodyKey(body))
}

export default function IncomingSmsPrompt() {
  const userId = useAuth().user?.id
  const { settings } = useAppSettings()
  const { activeSpaceId } = useSpace()
  const toast = useToast()
  const categories = useMemo(() => settings.budget.map((b) => b.category), [settings.budget])
  // Read when a draft is built; kept in a ref so a late load doesn't reset a draft being edited.
  const memory = useCategoryMemory()
  const memoryRef = useRef(memory)
  const editedId = useRef(null)
  useEffect(() => {
    memoryRef.current = memory
  }, [memory])
  const paymentMethods = useMemo(
    () => (settings.payment_methods?.length ? settings.payment_methods : ['Mobile money', 'Bank transfer', 'Cash']),
    [settings.payment_methods],
  )
  const incomeSources = useMemo(() => incomeSourceOptions(settings), [settings])
  // SMS rules, read through a ref so the queue callbacks stay stable.
  const rules = useRef(settings.sms_automation)
  useEffect(() => {
    rules.current = settings.sms_automation
  }, [settings.sms_automation])
  const parseOne = useCallback(
    (body, date) => parseInboxMessages([{ body, date }], { ownAccounts: rules.current?.own_accounts ?? [] })[0],
    [],
  )

  // Queue of raw messages: { id, body, date, origin: 'android' | 'link' }
  const [queue, setQueue] = useState(() => readJson(LINK_QUEUE_KEY, []))
  const [draft, setDraft] = useState(null)
  const [draftFor, setDraftFor] = useState(null)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)

  const enqueue = useCallback((items) => {
    setQueue((prev) => {
      const keys = new Set(prev.map((q) => bodyKey(q.body)))
      const add = items.filter((it) => it.body && !keys.has(bodyKey(it.body)) && !wasHandled(it.body))
      // Codes, failed transactions, promos: not worth a prompt. Android ones are cleared from the native queue too.
      const [keep, drop] = [[], []]
      // Moves between your own accounts aren't worth a prompt either.
      for (const it of add) {
        const tx = parseOne(it.body)
        ;(tx?.kind === 'skip' || tx?.ownTransfer ? drop : keep).push(it)
      }
      const droppedIds = drop.filter((it) => it.origin === 'android').map((it) => it.id)
      if (droppedIds.length) SmsInbox.removePending({ ids: droppedIds }).catch(() => {})
      if (!keep.length) return prev
      add.length = 0
      add.push(...keep)
      const next = [...prev, ...add]
      writeJson(LINK_QUEUE_KEY, next.filter((q) => q.origin !== 'android'))
      return next
    })
  }, [parseOne])

  const removeItem = useCallback((item) => {
    if (!item) return
    markHandled(item.body)
    setQueue((prev) => {
      const next = prev.filter((q) => q.id !== item.id)
      writeJson(LINK_QUEUE_KEY, next.filter((q) => q.origin !== 'android'))
      return next
    })
    if (item.origin === 'android') SmsInbox.removePending({ ids: [item.id] }).catch(() => {})
  }, [])

  // Android: queued messages from the background receiver, plus live ones while open.
  useEffect(() => {
    if (!canReadSmsInbox) return undefined
    const loadPending = () =>
      SmsInbox.getPending()
        .then(({ messages }) => enqueue((messages || []).map((m) => ({ ...m, origin: 'android' }))))
        .catch(() => {})
    loadPending()
    let handle = null
    let stopped = false
    SmsInbox.addListener('smsReceived', (m) => enqueue([{ ...m, origin: 'android' }])).then((h) => {
      if (stopped) h.remove()
      else handle = h
    })
    const onVisible = () => {
      if (document.visibilityState === 'visible') loadPending()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      stopped = true
      handle?.remove()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [enqueue])

  // iPhone Shortcuts / any earmark://sms link, and in-page events.
  useEffect(() => {
    const addText = (body, date, address) =>
      enqueue([
        {
          id: `link-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          body,
          date: date ?? Date.now(),
          origin: 'link',
          ...(address ? { address } : {}),
        },
      ])
    const stopLinks = listenForSmsLinks((text, sender) => addText(text, undefined, sender))
    const onEvent = (e) => e.detail?.body && addText(e.detail.body, e.detail.date)
    window.addEventListener('earmark:sms-incoming', onEvent)
    return () => {
      stopLinks()
      window.removeEventListener('earmark:sms-incoming', onEvent)
    }
  }, [enqueue])

  const current = queue[0] ?? null

  // Build a draft for the message at the front of the queue; drop ones that aren't transactions or are already saved.
  useEffect(() => {
    if (!current) return undefined
    let cancelled = false
    const tx = parseOne(current.body, current.date)
    if (!tx || tx.kind === 'skip' || tx.ownTransfer) {
      Promise.resolve().then(() => !cancelled && removeItem(current))
      return () => {
        cancelled = true
      }
    }
    const opts = { categories, paymentMethods, incomeSources, memory: memoryRef.current, investmentsCategory: settings.investments_category }
    const d = buildDraft(tx, current.id, opts)
    // In the prompt a withdrawal is offered as an expense; the user can still dismiss it.
    if (tx.kind === 'transfer' && d.kind === 'skip') d.kind = 'expense'
    const check = tx.ref ? findExistingRefs([tx.ref]).catch(() => new Set()) : Promise.resolve(new Set())
    check.then(async (found) => {
      if (cancelled) return
      if (tx.ref && found.has(safeRef(tx.ref))) {
        removeItem(current)
        return
      }
      // Trusted sender (Settings › SMS): add it without asking, with Undo.
      const sender = classifySender(current.address)
      const trusted =
        sender &&
        (rules.current?.auto_senders ?? []).includes(sender.group === 'bank' ? 'Bank' : sender.name) &&
        (tx.kind === 'expense' || tx.kind === 'income')
      // Possibly added already, by hand or from a statement: ask instead.
      const repeat = trusted ? await checkRepeat(draftItem(d), { userId, spaceId: activeSpaceId }) : null
      if (cancelled) return
      if (trusted && !repeat) {
        removeItem(current)
        saveDrafts([d], { includeFees: true, fallbackCategory: categories[0], sharedProfileId: activeSpaceId }).then((res) => {
          if (res.error) {
            toast({ tone: 'error', message: `Couldn't add the ${sender.name} message: ${res.error.message}` })
            return
          }
          toast({
            message: `Added from ${sender.name}: ${d.kind === 'income' ? '+' : '−'}UGX ${fmt(draftAmount(d, true))} · ${d.kind === 'income' ? d.source : d.category}`,
            action: {
              label: 'Undo',
              onClick: () => void undoSavedDrafts(res.ids).then((err) => toast(err ? { tone: 'error', message: "Couldn't undo it." } : 'Removed')),
            },
          })
        })
        return
      }
      // Adding a category rebuilds this; keep what's been changed by hand.
      if (editedId.current === current.id) return
      setDraft(d)
      setDraftFor(current.id)
      setEditing(false)
    })
    return () => {
      cancelled = true
    }
  }, [current, categories, paymentMethods, incomeSources, removeItem, parseOne, activeSpaceId, userId, toast, settings.investments_category])

  const shown = current && draft && draftFor === current.id ? draftItem(draft) : null
  const recorded = useRecordedEntries([shown?.date])
  const repeat = shown ? findRepeat(shown, recorded) : null

  if (!current || !draft || draftFor !== current.id) return null

  const set = (patch) => {
    editedId.current = current.id
    setDraft((d) => ({ ...d, ...patch }))
  }
  const amount = draftAmount(draft, true)
  const isIncome = draft.kind === 'income'
  const isInvestment = draft.kind === 'investment'
  const target = isInvestment ? 'Investments' : isIncome ? 'income' : 'expenses'

  const accept = async () => {
    setBusy(true)
    const res = await saveDrafts([draft], { includeFees: true, fallbackCategory: categories[0], sharedProfileId: activeSpaceId })
    setBusy(false)
    if (res.error) {
      toast({ tone: 'error', message: `Couldn't save: ${res.error.message}` })
      return
    }
    toast(`Added to ${target} · UGX ${fmt(amount)}`)
    removeItem(current)
  }

  const dismissAll = () => {
    for (const q of queue) removeItem(q)
  }

  return (
    <div className="sms-prompt" role="dialog" aria-label="New transaction from SMS">
      <div className="sms-prompt-head">
        <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13 }}>
          <MessageSquareText size={15} /> New transaction
          {queue.length > 1 && <span style={{ color: 'var(--muted)', fontWeight: 500 }}>· 1 of {queue.length}</span>}
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {queue.length > 1 && (
            <button type="button" onClick={dismissAll} disabled={busy} className="sms-prompt-more" style={{ padding: '4px 6px' }}>
              Dismiss all
            </button>
          )}
          <button type="button" onClick={() => removeItem(current)} aria-label="Close" className="sms-prompt-x">
            <X size={16} />
          </button>
        </span>
      </div>

      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginTop: 6 }}>
        <span style={{ fontSize: 22, fontWeight: 800, whiteSpace: 'nowrap', color: isIncome ? 'var(--green)' : isInvestment ? 'var(--accent)' : 'var(--text)' }}>
          {isIncome ? '+' : isInvestment ? '' : '−'}UGX {fmt(amount)}
        </span>
        <span style={{ fontSize: 12, color: 'var(--muted)', textAlign: 'right' }}>
          {draft.tx.label}
          {draft.tx.provider ? ` · ${draft.tx.provider}` : ''}
        </span>
      </div>
      <div style={{ fontSize: 13, marginTop: 2, wordBreak: 'break-word' }}>{draft.description}</div>
      {isInvestment && draft.investment?.suggested && (
        <div className="route-note">Looks like an investment in {draft.investment.asset}, so it goes to Investments, not spending.</div>
      )}
      {draft.tx.fee > 0 && draft.kind === 'expense' && (
        <div style={{ fontSize: 11, color: 'var(--muted)' }}>Includes UGX {fmt(draft.tx.fee)} in fees</div>
      )}
      {draft.tx.kind === 'transfer' && (
        <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>
          Cash withdrawal. Dismiss it if you log cash spending separately.
        </div>
      )}

      <div className="sms-prompt-row">
        <div className="sms-prompt-kind" role="group" aria-label="Add to">
          {[
            ['expense', 'Expense'],
            ['income', 'Income'],
            ['investment', 'Investment'],
          ].map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => set({ kind: k })}
              className={draft.kind === k ? 'active' : ''}
              aria-pressed={draft.kind === k}
            >
              {label}
            </button>
          ))}
        </div>
        {isInvestment ? (
          <select
            value={draft.investment?.tx_type ?? 'deposit'}
            onChange={(e) => set({ investment: { ...draft.investment, tx_type: e.target.value } })}
            aria-label="What happened"
          >
            {INVESTMENT_KINDS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        ) : isIncome ? (
          <select value={draft.source} onChange={(e) => set({ source: e.target.value })} aria-label="Income source">
            {incomeSources.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        ) : (
          <CategorySelect value={draft.category} categories={categories} spaceId={activeSpaceId} onChange={(category) => set({ category })} aria-label="Category" />
        )}
      </div>

      <button type="button" className="sms-prompt-more" onClick={() => setEditing((v) => !v)}>
        {editing ? <ChevronUp size={14} /> : <ChevronDown size={14} />} {editing ? 'Fewer details' : 'Edit details'}
      </button>
      {editing && (
        <div className="sms-import-fields" style={{ marginTop: 4 }}>
          {isInvestment && (
            <input
              value={draft.investment?.asset ?? ''}
              onChange={(e) => set({ investment: { ...draft.investment, asset: e.target.value } })}
              aria-label="Investment"
              placeholder="Which investment"
              style={{ gridColumn: 'span 2' }}
            />
          )}
          <input type="date" value={draft.date} onChange={(e) => set({ date: e.target.value })} aria-label="Date" />
          <input inputMode="decimal" value={draft.amount} onChange={(e) => set({ amount: e.target.value })} aria-label="Amount" />
          <select value={draft.payment_method} onChange={(e) => set({ payment_method: e.target.value })} aria-label="Payment method" style={{ gridColumn: 'span 2' }}>
            {[...new Set([...paymentMethods, draft.payment_method])].map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
          <input className="sms-import-desc" value={draft.description} onChange={(e) => set({ description: e.target.value })} aria-label="Description" />
          <p className="sms-import-desc" style={{ fontSize: 11, color: 'var(--muted)', margin: 0, wordBreak: 'break-word' }}>{draft.tx.raw}</p>
        </div>
      )}

      {repeat && (
        <div style={{ marginTop: 10 }}>
          <RepeatNote entry={repeat} question="Dismiss this if it’s the same money." />
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center' }}>
        <Btn onClick={() => void accept()} disabled={busy || amount <= 0 || !draft.date} style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1, justifyContent: 'center', whiteSpace: 'nowrap' }}>
          <Check size={15} /> {busy ? 'Adding…' : repeat ? 'Add it anyway' : `Add to ${target}`}
        </Btn>
        <Btn variant="ghost" onClick={() => removeItem(current)} disabled={busy}>
          Dismiss
        </Btn>
      </div>
    </div>
  )
}
