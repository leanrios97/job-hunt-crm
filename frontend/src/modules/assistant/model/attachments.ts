// Keep in sync with backend/assistant/attachments.py (a backend test compares them).
export const MAX_PER_MESSAGE = 5
export const MAX_PDF_BYTES = 10_000_000
export const MAX_IMAGE_BYTES = 7_000_000
const BYTES_PER_MB = 1_000_000

const PDF = 'application/pdf'
const IMAGES = ['image/gif', 'image/jpeg', 'image/png', 'image/webp']
export const CHAT_ACCEPT = [PDF, ...IMAGES].join(',')

export type FileProblem = { code: 'type' } | { code: 'size'; maxMb: number } | { code: 'upload' }

/** Why the assistant could not read this file, or null. The backend checks again. */
export function fileProblem(file: File): FileProblem | null {
  const limit = file.type === PDF ? MAX_PDF_BYTES : IMAGES.includes(file.type) ? MAX_IMAGE_BYTES : null
  if (limit === null) return { code: 'type' }
  return file.size > limit ? { code: 'size', maxMb: limit / BYTES_PER_MB } : null
}
