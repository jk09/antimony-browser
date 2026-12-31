import { imageTypes, limits, type Attachment, type ImageType } from '../../agent/ipc'

/** Pasted text longer than this becomes a "Pasted text" chip, like in the Claude prompt. */
export const LONG_PASTE_CHARS = 1000
export const LONG_PASTE_LINES = 20

export const isLongPaste = (text: string) =>
  text.length > LONG_PASTE_CHARS || text.split('\n').length > LONG_PASTE_LINES

function readAsBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''))
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file'))
    reader.readAsDataURL(file)
  })
}

/** The file's text; null if it isn't UTF-8 text. */
function readAsText(file: Blob): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(
          new Uint8Array(reader.result as ArrayBuffer),
        )
        resolve(text.includes('\0') ? null : text)
      } catch {
        resolve(null)
      }
    }
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file'))
    reader.readAsArrayBuffer(file)
  })
}

const megabytes = (bytes: number) => `${bytes / 1024 / 1024} MB`
const UNREADABLE = 'only images (PNG, JPEG, GIF, WebP), PDFs and text files'

/** A file as an attachment, or why it can't be one. */
async function readFile(file: File): Promise<Attachment | string> {
  // Main takes names of up to 200 characters.
  const name = file.name.slice(-200)
  if (imageTypes.includes(file.type as ImageType)) {
    if (file.size > limits.imageBytes) return `larger than ${megabytes(limits.imageBytes)}`
    return {
      kind: 'image',
      name: name || 'Pasted image',
      mediaType: file.type as ImageType,
      data: await readAsBase64(file),
    }
  }
  if (file.size === 0) return 'empty, or a folder'
  if (file.type === 'application/pdf') {
    if (file.size > limits.pdfBytes) return `larger than ${megabytes(limits.pdfBytes)}`
    return { kind: 'pdf', name: name || 'PDF', data: await readAsBase64(file) }
  }
  if (/^(image|audio|video)\//.test(file.type)) return UNREADABLE
  // A character takes up to 4 bytes.
  const tooLong = `longer than ${limits.textAttachmentChars.toLocaleString('en')} characters`
  if (file.size > limits.textAttachmentChars * 4) return tooLong
  const text = await readAsText(file)
  if (text === null) return UNREADABLE
  if (text.length > limits.textAttachmentChars) return tooLong
  return { kind: 'text', name: name || 'Text', text }
}

/** Reads files into attachments; returns an error message for the ones it can't take. */
export async function readFiles(
  files: File[],
  existing: number,
): Promise<{ attachments: Attachment[]; error: string | null }> {
  const attachments: Attachment[] = []
  const problems: string[] = []
  for (const file of files) {
    if (existing + attachments.length >= limits.attachments) {
      problems.push(TOO_MANY)
      break
    }
    // A folder, or a file that is gone, can't be read.
    const read = await readFile(file).catch(() => 'could not be read')
    if (typeof read === 'string') problems.push(`${file.name || 'file'}: ${read}`)
    else attachments.push(read)
  }
  return { attachments, error: problems.length ? problems.join('; ') : null }
}

export const TOO_MANY = `At most ${limits.attachments} attachments.`

export const imageUrl = (attachment: Attachment & { kind: 'image' }) =>
  `data:${attachment.mediaType};base64,${attachment.data}`

/** What to call a page: its title, else its address without the scheme. */
export const pageName = ({ url, title }: { url: string; title: string }) =>
  (title.trim() || url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')).slice(0, 200)
