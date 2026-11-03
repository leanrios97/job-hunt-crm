import { describe, expect, it } from 'vitest'
import { MAX_IMAGE_BYTES, MAX_PDF_BYTES, fileProblem } from './attachments'

function fileOf(type: string, size: number) {
  const file = new File(['x'], 'a', { type })
  Object.defineProperty(file, 'size', { value: size })
  return file
}

describe('fileProblem', () => {
  it('accepts PDFs and images within their limits', () => {
    expect(fileProblem(fileOf('application/pdf', MAX_PDF_BYTES))).toBeNull()
    expect(fileProblem(fileOf('image/png', MAX_IMAGE_BYTES))).toBeNull()
  })

  it('refuses what the assistant cannot read', () => {
    expect(fileProblem(fileOf('text/plain', 10))).toEqual({ code: 'type' })
    expect(fileProblem(fileOf('image/svg+xml', 10))).toEqual({ code: 'type' })
  })

  it('refuses files over their limit and says which limit', () => {
    expect(fileProblem(fileOf('application/pdf', MAX_PDF_BYTES + 1))).toEqual({ code: 'size', maxMb: 10 })
    expect(fileProblem(fileOf('image/jpeg', MAX_IMAGE_BYTES + 1))).toEqual({ code: 'size', maxMb: 7 })
  })
})
