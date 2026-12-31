import {
  imageTypes,
  limits,
  type Attachment,
  type Decision,
  type ImageType,
  type RunInput,
} from '../ipc'

/** Throws unless `data` is base64 of at most `bytes`; returns it. */
function parseBase64(data: unknown, bytes: number, what: string): string {
  if (typeof data !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
    throw new TypeError(`${what} data must be base64`)
  }
  if ((data.length * 3) / 4 > bytes) throw new TypeError(`${what} is too large`)
  return data
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const MAX_URL = 8192

function parseAttachment(value: unknown): Attachment {
  if (!isRecord(value)) throw new TypeError('attachment must be an object')
  const name = value['name']
  if (typeof name !== 'string' || name.length > 200) throw new TypeError('attachment name')
  if (value['kind'] === 'image') {
    const { mediaType, data } = value
    if (!imageTypes.includes(mediaType as ImageType)) throw new TypeError('unsupported image type')
    return {
      kind: 'image',
      name,
      mediaType: mediaType as ImageType,
      data: parseBase64(data, limits.imageBytes, 'image'),
    }
  }
  if (value['kind'] === 'pdf') {
    return { kind: 'pdf', name, data: parseBase64(value['data'], limits.pdfBytes, 'PDF') }
  }
  if (value['kind'] === 'page') {
    const { url } = value
    if (typeof url !== 'string' || url.length > MAX_URL || !/^https?:\/\/[^\s<>]+$/i.test(url)) {
      throw new TypeError('page address')
    }
    return { kind: 'page', name, url }
  }
  if (value['kind'] === 'text') {
    const text = value['text']
    if (typeof text !== 'string' || text.length > limits.textAttachmentChars) {
      throw new TypeError('pasted text is too long')
    }
    return { kind: 'text', name, text }
  }
  throw new TypeError('unknown attachment kind')
}

/** Throws unless `value` is a prompt with valid attachments. */
export function parseRunInput(value: unknown): RunInput {
  if (!isRecord(value)) throw new TypeError('expected { text, attachments }')
  const { text, attachments } = value
  if (typeof text !== 'string' || text.length > limits.promptChars) throw new TypeError('text')
  if (!Array.isArray(attachments) || attachments.length > limits.attachments) {
    throw new TypeError(`at most ${limits.attachments} attachments`)
  }
  const input = { text, attachments: attachments.map(parseAttachment) }
  if (!text.trim() && input.attachments.length === 0) throw new TypeError('empty prompt')
  return input
}

export function parseDecision(value: unknown): Decision {
  if (value === 'allow' || value === 'allow-run' || value === 'deny') return value
  throw new TypeError('decision must be allow, allow-run or deny')
}

/** The name after /help; '' for the overview. */
export function parseHelpName(value: unknown): string {
  if (typeof value !== 'string' || value.length > 100) {
    throw new TypeError('help name must be a string of at most 100 characters')
  }
  return value
}
