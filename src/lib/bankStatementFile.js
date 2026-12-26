import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { parseCsvText } from './csvExpenses'
import { parseStatementLines, parseStatementMatrix } from './bankStatement'

/** The PDF is locked; ask for its password and try again. */
export class StatementPasswordError extends Error {
  constructor(wrong) {
    super(wrong ? "That password didn't open the file. Try again." : 'This statement is locked with a password.')
    this.name = 'StatementPasswordError'
  }
}

/** Words with their positions, grouped into lines from top to bottom. */
function pageLines(items) {
  const words = []
  for (const item of items) {
    const str = item?.str || ''
    if (!str.trim()) continue
    const x = Number(item.transform?.[4] || 0)
    const y = Number(item.transform?.[5] || 0)
    const perChar = (Number(item.width) || 0) / str.length
    // One text run can hold several columns, so split it and share the width out.
    for (const m of str.matchAll(/\S+/g)) {
      words.push({ text: m[0], x0: x + m.index * perChar, x1: x + (m.index + m[0].length) * perChar, y })
    }
  }
  words.sort((a, b) => b.y - a.y)
  const lines = []
  for (const w of words) {
    const line = lines.at(-1)
    if (line && Math.abs(line.y - w.y) <= 2.5) line.words.push(w)
    else lines.push({ y: w.y, words: [w] })
  }
  return lines.map((l) => l.words.sort((a, b) => a.x0 - b.x0))
}

async function readPdf(file, password) {
  GlobalWorkerOptions.workerSrc = pdfWorker
  const task = getDocument({ data: new Uint8Array(await file.arrayBuffer()), password: password || undefined })
  let pdf
  try {
    pdf = await task.promise
  } catch (e) {
    if (e?.name === 'PasswordException') throw new StatementPasswordError(Boolean(password))
    throw new Error("Couldn't open that PDF. Download it from your bank again, or try a CSV or Excel copy.")
  }
  try {
    const lines = []
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n)
      lines.push(...pageLines((await page.getTextContent()).items))
    }
    if (!lines.length) {
      throw new Error('That PDF is a scan or photo, so its text can’t be read. Download the statement from your bank’s app or website instead.')
    }
    return parseStatementLines(lines)
  } finally {
    void pdf.destroy()
  }
}

function cellText(value) {
  if (value == null) return ''
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  if (typeof value === 'object') {
    if (value.richText) return value.richText.map((r) => r.text).join('')
    return cellText(value.result ?? value.text ?? '')
  }
  return String(value)
}

async function readXlsx(file) {
  const { default: ExcelJS } = await import('exceljs')
  const wb = new ExcelJS.Workbook()
  try {
    await wb.xlsx.load(await file.arrayBuffer())
  } catch {
    throw new Error("Couldn't open that spreadsheet. If it has a password, remove it, or save the file as CSV.")
  }
  const sheets = wb.worksheets.map((ws) => {
    const matrix = []
    ws.eachRow((row) => {
      const cells = []
      row.eachCell({ includeEmpty: true }, (cell, i) => {
        cells[i - 1] = cellText(cell.value)
      })
      matrix.push(cells)
    })
    return parseStatementMatrix(matrix)
  })
  return sheets.sort((a, b) => b.rows.length - a.rows.length)[0]
}

function readText(text) {
  const head = text.slice(0, 4000)
  const count = (ch) => head.split(ch).length
  if (count('\t') > count(',')) return parseStatementMatrix(text.split(/\r?\n/).map((l) => l.split('\t')))
  if (count(';') > count(',')) return parseStatementMatrix(text.split(/\r?\n/).map((l) => l.split(';').map((c) => c.replace(/^"|"$/g, ''))))
  return parseStatementMatrix(parseCsvText(text))
}

/**
 * Read one statement on this device; nothing is uploaded.
 * Throws StatementPasswordError for a locked PDF, or an Error with a message to show.
 */
export async function readStatementFile(file, { password = '' } = {}) {
  const name = String(file?.name || '').toLowerCase()
  const type = String(file?.type || '').toLowerCase()
  let statement
  if (type.includes('pdf') || name.endsWith('.pdf')) statement = await readPdf(file, password)
  else if (name.endsWith('.xlsx')) statement = await readXlsx(file)
  else if (name.endsWith('.xls')) throw new Error('That is an older Excel file. Save it as .xlsx or CSV and add it again.')
  else if (type.startsWith('image/')) throw new Error('Photos of statements can’t be read. Use the PDF, Excel or CSV from your bank.')
  else statement = readText(await file.text())

  if (statement.currency !== 'UGX') {
    throw new Error(`That statement is in ${statement.currency}. Only shilling statements can be compared for now.`)
  }
  if (!statement.rows.length) {
    throw new Error("Couldn't find any transactions in that file. If your bank offers a CSV or Excel download, try that.")
  }
  return statement
}
