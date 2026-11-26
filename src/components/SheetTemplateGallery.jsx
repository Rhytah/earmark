import { useState } from 'react'
import { Download, Eye, Loader2 } from 'lucide-react'
import { useAppSettings } from '../context/useAppSettings'
import { useToast } from '../context/toastContext'
import { SHEET_TEMPLATES, downloadSheetTemplate } from '../lib/sheetTemplates'
import { downloadExpenseSheetTemplate } from '../lib/sheetTemplate'
import SheetTemplatePreview from './SheetTemplatePreview'

/** Tiny spreadsheet-looking preview drawn in the template's colours. */
function MiniSheet({ template }) {
  const [primary, soft] = template.preview
  const cols = template.paidBy ? 6 : 5
  return (
    <div className="tpl-mini" aria-hidden>
      <div className="tpl-mini-tabs">
        <span style={{ background: primary }} />
        {template.summary && <span style={{ background: soft, borderColor: primary }} />}
        <span />
      </div>
      <div className="tpl-mini-grid" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
        {Array.from({ length: cols }).map((_, i) => (
          <i key={`h${i}`} className="tpl-mini-head" style={{ background: primary }} />
        ))}
        {Array.from({ length: cols * 4 }).map((_, i) => (
          <i key={i} style={{ background: Math.floor(i / cols) % 2 ? soft : 'transparent' }} />
        ))}
      </div>
      {template.summary && (
        <div className="tpl-mini-bars">
          {[72, 45, 90].map((w) => (
            <b key={w}>
              <em style={{ width: `${w}%`, background: primary }} />
            </b>
          ))}
        </div>
      )}
    </div>
  )
}

export default function SheetTemplateGallery() {
  const { settings } = useAppSettings()
  const toast = useToast()
  const [busy, setBusy] = useState(null)
  const [previewing, setPreviewing] = useState(null)

  const download = async (tpl) => {
    setBusy(tpl.id)
    try {
      await downloadSheetTemplate(tpl.id, settings)
      toast(`${tpl.name} template downloaded — now upload it to Google Sheets`)
    } catch (e) {
      toast({ tone: 'error', message: e?.message || 'Could not create the template.' })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="tpl-gallery">
      <div className="tpl-cards">
        {SHEET_TEMPLATES.map((tpl) => (
          <div key={tpl.id} className="tpl-card" style={{ '--tpl': tpl.preview[0] }}>
            <MiniSheet template={tpl} />
            <div className="tpl-card-body">
              <strong>{tpl.name}</strong>
              <span className="tpl-card-tagline">{tpl.tagline}</span>
              <p>{tpl.description}</p>
            </div>
            <div className="tpl-card-actions">
              <button type="button" className="tpl-card-btn tpl-card-btn-ghost" onClick={() => setPreviewing(tpl)}>
                <Eye size={15} /> Preview
              </button>
              <button type="button" className="tpl-card-btn" onClick={() => void download(tpl)} disabled={Boolean(busy)}>
                {busy === tpl.id ? <Loader2 size={15} className="spin-icon" /> : <Download size={15} />}
                {busy === tpl.id ? 'Preparing…' : 'Download'}
              </button>
            </div>
          </div>
        ))}
      </div>

      <p className="tpl-personal">
        ✨ Each template comes with dropdowns for <strong>your</strong> budget categories and payment methods.
      </p>

      <ol className="tpl-steps">
        <li>
          <span>1</span>
          <div>
            <strong>Open it in Google Sheets</strong>
            Go to <a href="https://sheets.new" target="_blank" rel="noreferrer">sheets.new</a>, then File → Import → Upload
            and choose “Replace spreadsheet”.
          </div>
        </li>
        <li>
          <span>2</span>
          <div>
            <strong>Share it</strong>
            Share → General access → “Anyone with the link” as Viewer.
          </div>
        </li>
        <li>
          <span>3</span>
          <div>
            <strong>Copy the link</strong>
            Open the Expenses tab and copy the address from your browser.
          </div>
        </li>
        <li>
          <span>4</span>
          <div>
            <strong>Paste it below</strong>
            Then press Sync now — new rows show up in Earmark automatically.
          </div>
        </li>
      </ol>

      {previewing && (
        <SheetTemplatePreview
          template={previewing}
          settings={settings}
          onClose={() => setPreviewing(null)}
          onDownload={() => void download(previewing)}
          downloading={busy === previewing.id}
        />
      )}

      <button type="button" className="tpl-csv-link" onClick={() => downloadExpenseSheetTemplate(settings)}>
        Prefer a plain CSV? Download the basic version
      </button>
    </div>
  )
}
