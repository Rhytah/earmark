import { useEffect, useRef, useState } from 'react'
import { markConfirmHostReady } from '../lib/confirm'

/**
 * Draws the questions asked with confirmAction() / askText(): a sheet that slides up
 * on phones and a small dialog on wider screens. Escape or tapping outside cancels.
 */
export default function ConfirmHost() {
  const [req, setReq] = useState(null)
  const [text, setText] = useState('')
  const okRef = useRef(null)
  const cancelRef = useRef(null)
  const inputRef = useRef(null)

  useEffect(() => {
    markConfirmHostReady(true)
    const onAsk = (e) => {
      setText(e.detail.opts.initial ?? '')
      setReq(e.detail)
    }
    window.addEventListener('earmark:confirm', onAsk)
    return () => {
      markConfirmHostReady(false)
      window.removeEventListener('earmark:confirm', onAsk)
    }
  }, [])

  const close = (value) => {
    req?.resolve(value)
    setReq(null)
  }
  const cancel = () => close(req?.kind === 'text' ? null : false)
  const ok = () => close(req?.kind === 'text' ? text : true)

  useEffect(() => {
    if (!req) return
    // Risky actions start on Cancel, so an accidental Enter can't delete anything.
    ;(req.kind === 'text' ? inputRef : req.opts.danger ? cancelRef : okRef).current?.focus()
    const onKey = (e) => {
      if (e.key === 'Escape') cancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!req) return null
  const { opts, kind } = req
  const textEmpty = kind === 'text' && !text.trim()

  return (
    <div className="confirm-backdrop" onMouseDown={(e) => e.target === e.currentTarget && cancel()}>
      <div className="confirm-sheet" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
        {opts.emoji && <div className="confirm-emoji" aria-hidden>{opts.emoji}</div>}
        <h2 id="confirm-title" className="confirm-title">{opts.title}</h2>
        {opts.message && <p className="confirm-message">{opts.message}</p>}
        {kind === 'text' && (
          <input
            ref={inputRef}
            className="confirm-input"
            value={text}
            placeholder={opts.placeholder}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !textEmpty && ok()}
          />
        )}
        <div className="confirm-actions">
          <button ref={cancelRef} type="button" className="confirm-btn confirm-btn--cancel" onClick={cancel}>
            {opts.cancelLabel || 'Cancel'}
          </button>
          <button
            ref={okRef}
            type="button"
            className={`confirm-btn ${opts.danger ? 'confirm-btn--danger' : 'confirm-btn--ok'}`}
            onClick={ok}
            disabled={textEmpty}
          >
            {opts.confirmLabel || (kind === 'text' ? 'Save' : 'OK')}
          </button>
        </div>
      </div>
    </div>
  )
}
