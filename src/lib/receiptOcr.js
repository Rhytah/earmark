import { registerPlugin } from '@capacitor/core'
import { isNativeApp, nativePlatform } from './native'

/**
 * Read the text in a receipt photo for free:
 *  - iPhone app: Apple Vision (ios/App/App/ReceiptOcrPlugin.swift)
 *  - Android app: Google ML Kit (android/.../ReceiptOcrPlugin.java), or Tesseract if ML Kit isn't ready
 *  - website: Tesseract.js, loaded only when first needed
 * Nothing leaves the device.
 */
const ReceiptOcr = registerPlugin('ReceiptOcr')

const MAX_SIDE = 2000

async function loadImage(blob) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob, { imageOrientation: 'from-image' })
    } catch {
      // fall through to <img>, e.g. formats createImageBitmap can't decode
    }
  }
  const url = URL.createObjectURL(blob)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return img
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Downscale a photo (keeps receipts sharp, avoids huge uploads) and return a JPEG Blob. */
export async function shrinkImage(blob, maxSide = MAX_SIDE, quality = 0.85) {
  const img = await loadImage(blob)
  const w = img.width
  const h = img.height
  if (!w || !h) throw new Error("Couldn't open that photo.")
  const scale = Math.min(1, maxSide / Math.max(w, h))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  img.close?.()
  const out = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
  if (!out) throw new Error("Couldn't prepare that photo.")
  return out
}

export async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

function groupRows(items, slope) {
  const placed = items
    .map((it) => ({ it, mid: it.y + it.h / 2 - slope * (it.x + it.w / 2) }))
    .sort((a, b) => a.mid - b.mid)
  const rows = []
  for (const p of placed) {
    const row = rows[rows.length - 1]
    const near = row && Math.abs(p.mid - row.mid) < Math.min(p.it.h, row.h) * 0.6
    // Two pieces that overlap left-to-right can't be on the same row.
    const clash = row && row.items.some((o) => p.it.x < o.x + o.w && o.x < p.it.x + p.it.w)
    if (near && !clash) {
      row.items.push(p.it)
      row.mid = (row.mid * (row.items.length - 1) + p.mid) / row.items.length
    } else {
      rows.push({ mid: p.mid, h: p.it.h, items: [p.it] })
    }
  }
  return rows
}

/**
 * Put OCR'd pieces back into receipt rows. Vision/ML Kit often return "TOTAL" and "25,300"
 * as separate pieces; joining pieces on the same line keeps each label with its amount.
 * Photos are rarely straight, so try a few tilts and keep the one that lines up best.
 */
export function linesToText(lines) {
  const items = (lines || []).filter((l) => l?.text?.trim())
  if (!items.length) return ''
  if (items.some((l) => [l.x, l.y, l.w, l.h].some((v) => typeof v !== 'number'))) {
    return items.map((l) => l.text).join('\n')
  }

  let best = null
  for (let i = -24; i <= 24; i += 1) {
    const slope = i * 0.005 // about ±7°
    const rows = groupRows(items, slope)
    if (!best || rows.length < best.rows.length || (rows.length === best.rows.length && Math.abs(slope) < Math.abs(best.slope))) {
      best = { slope, rows }
    }
  }
  return best.rows.map((r) => r.items.sort((a, b) => a.x - b.x).map((i) => i.text.trim()).join('  ')).join('\n')
}

let tesseractWorker = null

async function recognizeOnWeb(blob) {
  if (!tesseractWorker) {
    tesseractWorker = import('tesseract.js').then(({ createWorker }) => createWorker('eng'))
  }
  try {
    const worker = await tesseractWorker
    const { data } = await worker.recognize(blob)
    return String(data?.text || '')
  } catch (e) {
    tesseractWorker = null
    throw new Error(
      navigator.onLine === false
        ? 'Reading photos on the website needs a connection the first time. Try again online, or use the Earmark app.'
        : `Couldn't read the photo: ${e?.message || e}`,
    )
  }
}

/** Text of a receipt image (File/Blob), read on the device. */
export async function recognizeReceiptText(blob) {
  const small = await shrinkImage(blob)
  if (isNativeApp) {
    try {
      const { lines } = await ReceiptOcr.recognize({ image: await blobToBase64(small) })
      return linesToText(lines)
    } catch (e) {
      // Android: ML Kit's model may still be downloading, or the phone has no Google Play services.
      if (nativePlatform !== 'android') throw e
    }
  }
  return recognizeOnWeb(small)
}
