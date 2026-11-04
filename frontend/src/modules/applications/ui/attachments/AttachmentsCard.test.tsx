import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Toaster } from '../../../../shared/feedback/Toaster'
import { createTestQueryClient } from '../../../../test/render'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse, makeAttachment, paginated } from '../../../../test/fixtures'
import type { Attachment } from '../../model/types'
import { AttachmentsCard } from './AttachmentsCard'

let files: Attachment[]
let fetchMock: ReturnType<typeof vi.fn>

function renderCard() {
  const qc = createTestQueryClient()
  render(
    <QueryClientProvider client={qc}>
      <AttachmentsCard applicationId={7} />
      <Toaster />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  files = [makeAttachment({ id: 1, original_name: 'cv.pdf', size: 1_572_864 })]
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      const uploaded = makeAttachment({ id: 2, original_name: 'shot.png' })
      files = [uploaded, ...files]
      return jsonResponse(uploaded, 201)
    }
    if (init?.method === 'DELETE') {
      files = []
      return new Response(null, { status: 204 })
    }
    return jsonResponse(paginated(files))
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => vi.unstubAllGlobals())

describe('AttachmentsCard', () => {
  it('lists the files of the application with a download link', async () => {
    renderCard()
    const link = await screen.findByRole('link', { name: 'Download cv.pdf' })
    expect(link).toHaveAttribute('href', '/api/attachments/1/download/')
    expect(screen.getByText('1.5 MB')).toBeInTheDocument()
    expect(fetchMock.mock.calls[0][0]).toContain('application=7')
  })

  it('says when there are no files', async () => {
    files = []
    renderCard()
    expect(await screen.findByText('No files yet.')).toBeInTheDocument()
  })

  it('uploads a file linked to the application', async () => {
    renderCard()
    await screen.findByRole('link', { name: 'Download cv.pdf' })
    await userEvent.upload(screen.getByLabelText('Add file'), new File(['x'], 'shot.png', { type: 'image/png' }))

    expect(await screen.findByRole('link', { name: 'Download shot.png' })).toBeInTheDocument()
    const [url, init] = fetchMock.mock.calls.find(([, i]) => (i as RequestInit | undefined)?.method === 'POST') as [string, RequestInit]
    expect(url).toBe('/api/attachments/')
    const form = init.body as FormData
    expect(form.get('application')).toBe('7')
    expect((form.get('file') as File).name).toBe('shot.png')
  })

  it('shows why an upload failed', async () => {
    renderCard()
    await screen.findByRole('link', { name: 'Download cv.pdf' })
    fetchMock.mockImplementationOnce(async () => jsonResponse({ file: ['This file type is not supported.'] }, 400))
    await userEvent.upload(screen.getByLabelText('Add file'), new File(['x'], 'a.pdf', { type: 'application/pdf' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('This file type is not supported.'))
  })

  it('keeps the uploading state until every picked file is done, and reports a failure', async () => {
    const posts: ((response: Response) => void)[] = []
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return new Promise<Response>((resolve) => posts.push(resolve))
      return jsonResponse(paginated(files))
    })
    renderCard()
    await screen.findByRole('link', { name: 'Download cv.pdf' })
    await userEvent.upload(screen.getByLabelText('Add file'), [
      new File(['x'], 'a.png', { type: 'image/png' }),
      new File(['y'], 'b.png', { type: 'image/png' }),
    ])
    await waitFor(() => expect(posts).toHaveLength(2))

    posts[0](jsonResponse({ file: ['This file type is not supported.'] }, 400))
    await new Promise((resolve) => setTimeout(resolve))
    expect(screen.getByText('Uploading…')).toBeInTheDocument()

    posts[1](jsonResponse(makeAttachment({ id: 2, original_name: 'b.png' }), 201))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('This file type is not supported.'))
    await waitFor(() => expect(screen.queryByText('Uploading…')).not.toBeInTheDocument())
  })

  it('deletes a file after confirming', async () => {
    renderCard()
    await userEvent.click(await screen.findByRole('button', { name: 'Delete cv.pdf' }))
    await userEvent.click(within(screen.getByRole('alertdialog', { name: 'Delete cv.pdf?' })).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(screen.getByText('No files yet.')).toBeInTheDocument())
    expect(fetchMock.mock.calls.some(([url, i]) => url === '/api/attachments/1/' && (i as RequestInit)?.method === 'DELETE')).toBe(true)
  })

  it('keeps the file when the confirmation is declined', async () => {
    renderCard()
    await userEvent.click(await screen.findByRole('button', { name: 'Delete cv.pdf' }))
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([, i]) => (i as RequestInit | undefined)?.method === 'DELETE')).toBe(false)
  })
})
