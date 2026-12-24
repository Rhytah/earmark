import { supabase } from './supabase'
import { edgeFunctionErrorMessage } from './edgeFunctionErrors'
import { parseExpenseDate } from './csvExpenses'
import { readDocument } from './readanyClient'
import { expenseFromDocumentText } from './receiptFromText'
import { blobToBase64, recognizeReceiptText, shrinkImage } from './receiptOcr'
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

function matchFromList(raw, options, fallback) {
  const x = String(raw ?? '').trim()
  if (!x) return fallback
  const exact = options.find((o) => o === x)
  if (exact) return exact
  const lower = options.find((o) => o.toLowerCase() === x.toLowerCase())
  if (lower) return lower
  const lowerX = x.toLowerCase()
  for (const o of options) {
    const ol = o.toLowerCase()
    if (lowerX.includes(ol) || ol.includes(lowerX)) return o
  }
  return fallback
}

/** Normalize AI / local output into an expense form shape. */
export function normalizeScannedExpense(raw, { categories, paymentMethods }) {
  const expense = raw?.expense ?? raw ?? {}
  const today = new Date().toISOString().slice(0, 10)
  const date = parseExpenseDate(expense.date) || today
  const amountRaw = String(expense.amount ?? '').replace(/,/g, '')
  const amount = Number(amountRaw.replace(/[^\d.-]/g, ''))
  const description = String(expense.description || expense.merchant || '').trim() || 'Receipt purchase'
  const category = matchFromList(expense.category, categories, categories[0] || '')
  const payment_method = matchFromList(expense.payment_method, paymentMethods, paymentMethods[0] || 'Card')

  const items = (Array.isArray(raw?.items) ? raw.items : [])
    .map((item) => {
      const n = Number(String(item?.amount ?? '').replace(/,/g, '').replace(/[^\d.-]/g, ''))
      return {
        description: String(item?.description || item?.name || '').trim().slice(0, 200),
        amount: Number.isFinite(n) && n > 0 ? n : '',
        category: matchFromList(item?.category, categories, category),
      }
    })
    .filter((item) => item.description && item.amount)

  return {
    date,
    amount: Number.isFinite(amount) && amount > 0 ? amount : '',
    items,
    description,
    category,
    payment_method,
    confidence: raw?.confidence || 'medium',
    notes: raw?.notes || '',
    amountFound: raw?.amountFound ?? (Number.isFinite(amount) && amount > 0),
  }
}

function isImageFile(file) {
  const name = String(file?.name || '').toLowerCase()
  const type = String(file?.type || '').toLowerCase()
  return type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|tiff?|heic)$/i.test(name)
}

/** First page of a scanned PDF as an image, so it can be read like a photo. */
async function pdfFirstPageImage(file) {
  GlobalWorkerOptions.workerSrc = pdfWorker
  const pdf = await getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise
  try {
    const page = await pdf.getPage(1)
    const base = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: Math.min(3, 2000 / Math.max(base.width, base.height)) })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    await page.render({ canvasContext: canvas.getContext('2d'), viewport, canvas }).promise
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
    if (!blob) throw new Error("Couldn't open that PDF.")
    return blob
  } finally {
    void pdf.destroy()
  }
}

/** Paid fallback: Claude reads the receipt. Photos are shrunk first (smaller, faster, under the size limit). */
export async function scanReceiptWithAi(file, { categories, paymentMethods }) {
  if (!file) throw new Error('Choose a receipt photo or PDF first.')
  const image = isImageFile(file)
  const blob = image ? await shrinkImage(file, 1600) : file
  const payload = {
    name: image ? 'receipt.jpg' : file.name,
    mimeType: image ? 'image/jpeg' : file.type || 'application/pdf',
    contentBase64: await blobToBase64(blob),
  }

  const { data, error } = await supabase.functions.invoke('receipt-scanner', {
    body: { file: payload, categories, paymentMethods },
  })

  if (error) {
    throw new Error(await edgeFunctionErrorMessage(error, data, 'AI receipt reading is unavailable right now.'))
  }
  if (data?.error) throw new Error(String(data.error))

  return { ...normalizeScannedExpense(data, { categories, paymentMethods }), source: 'ai' }
}

/**
 * Free: read the receipt on this device, no AI.
 *  - text PDFs: readany pulls the text out
 *  - photos and scanned PDFs: on-device text recognition (see receiptOcr.js)
 * Then plain rules find the total, date and shop (receiptFromText.js).
 */
export async function scanReceipt(file, { categories, paymentMethods }) {
  if (!file) throw new Error('Choose a receipt photo or PDF first.')
  const opts = { categories, paymentMethods }

  let text = ''
  let source = 'photo'
  if (isImageFile(file)) {
    text = await recognizeReceiptText(file)
  } else {
    let doc = null
    try {
      doc = await readDocument(file)
    } catch {
      doc = null
    }
    if (doc?.markdown?.trim() && !doc.needsOcr) {
      text = doc.markdown
      source = 'pdf'
    } else {
      text = await recognizeReceiptText(await pdfFirstPageImage(file))
    }
  }

  if (!text.trim()) {
    throw new Error("Couldn't find any writing on this receipt. Try a sharper photo in good light, flat and filling the frame.")
  }
  const parsed = expenseFromDocumentText(text, { ...opts, source })
  return { ...normalizeScannedExpense(parsed, opts), source }
}
