// What a script may save, turned into a file's bytes. Pure: no electron, Node or React imports.

const MAX_BYTES = 10 * 1024 * 1024
const PNG = 'data:image/png;base64,'
const NUMBER = /^-?\d+([.,]\d+)?$/

export interface FileToSave {
  /** A bare file name with one of the allowed extensions. */
  name: string
  extension: 'txt' | 'md' | 'json' | 'csv' | 'png'
  bytes: Uint8Array
}

/** What a spreadsheet would run as a formula is written as text. */
function cell(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (typeof value !== 'string') throw new TypeError('A cell is text, a number or true or false.')
  const safe = /^[\s]*[=+\-@]/.test(value) && !NUMBER.test(value) ? `'${value}` : value
  return /[",;\r\n\t]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

function toCsv(rows: unknown): string {
  if (!Array.isArray(rows) || !rows.every((row) => Array.isArray(row))) {
    throw new TypeError('rows is a list of lists')
  }
  // The mark lets spreadsheets read letters outside ASCII.
  return `\ufeff${rows.map((row: unknown[]) => `${row.map(cell).join(',')}\r\n`).join('')}`
}

function toPng(value: unknown): Uint8Array {
  if (typeof value !== 'string' || !value.startsWith(PNG)) {
    throw new TypeError('png is what canvas.toDataURL() gives')
  }
  if (value.length > PNG.length + (MAX_BYTES * 4) / 3 + 4) throw tooLarge()
  let raw: string
  try {
    raw = atob(value.slice(PNG.length))
  } catch (error) {
    throw new TypeError('png is what canvas.toDataURL() gives', { cause: error })
  }
  if (!raw.startsWith('\x89PNG\r\n\x1a\n')) throw new TypeError('That is not a PNG picture.')
  return Uint8Array.from(raw, (char) => char.charCodeAt(0))
}

const tooLarge = () => new TypeError('A file can have up to 10 MB.')

/**
 * Checks `browser.files.save({ name, text | rows | png })`. No HTML or SVG: opened in another
 * browser, they could run a script outside the sealed page.
 */
export function parseFile(args: Record<string, unknown>): FileToSave {
  const { name } = args
  if (typeof name !== 'string' || name.length > 120) throw new TypeError('name is a file name')
  const match = /^(.*)\.(txt|md|json|csv|png)$/i.exec(name.trim())
  if (!match) throw new TypeError('name ends in .txt, .md, .json, .csv or .png')
  const extension = match[2]!.toLowerCase() as FileToSave['extension']
  const base =
    match[1]!
      .replace(/[\p{Cc}\p{Cf}<>:"/\\|?*]+/gu, '-')
      .replace(/^[\s.]+|[\s.]+$/g, '')
      .replace(/^(con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/i, '$1-') || 'result'
  const kind = extension === 'csv' ? 'rows' : extension === 'png' ? 'png' : 'text'
  if (args[kind] === undefined) throw new TypeError(`A .${extension} file is made from ${kind}`)
  let bytes: Uint8Array
  if (kind === 'png') bytes = toPng(args['png'])
  else {
    const text = kind === 'rows' ? toCsv(args['rows']) : args['text']
    if (typeof text !== 'string') throw new TypeError('text is a string')
    bytes = new TextEncoder().encode(text)
  }
  if (bytes.length > MAX_BYTES) throw tooLarge()
  return { name: `${base}.${extension}`, extension, bytes }
}
