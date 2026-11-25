import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../../shared/i18n'
import { jsonResponse, makeAttachment } from '../../../test/fixtures'
import { sseResponse, sseStream } from '../../../test/sse'
import { AssistantBubble } from './AssistantBubble'
import { conversationDeleted, newConversation, openConversation } from '../model/assistantEvents'

function renderBubble(path = '/') {
  const qc = new QueryClient()
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <AssistantBubble />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

function mockFetch(...responses: Response[]) {
  const fn = vi.fn(async () => responses.shift()!)
  vi.stubGlobal('fetch', fn)
  return fn
}

const toggle = () => screen.getByRole('button', { name: 'Assistant' })
const input = () => screen.getByRole('textbox', { name: 'Message' })

async function openPanel() {
  await userEvent.click(toggle())
  return screen.getByRole('dialog', { name: 'Assistant' })
}

beforeEach(() => sessionStorage.clear())
afterEach(() => vi.unstubAllGlobals())

describe('AssistantBubble', () => {
  it('opens a panel with the input focused and closes it with Escape', async () => {
    renderBubble()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(toggle()).toHaveAttribute('aria-expanded', 'false')

    await openPanel()
    expect(input()).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Close assistant' })).toBeInTheDocument()

    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(toggle()).toHaveFocus()
  })

  it('sends the message with the page context and streams the reply', async () => {
    const stream = sseStream()
    const fetchMock = mockFetch(stream.response)
    renderBubble('/applications/5')
    await openPanel()

    await userEvent.type(input(), 'Move it to interviewing{Enter}')
    expect(screen.getByText('Move it to interviewing')).toBeInTheDocument()
    expect(input()).toHaveValue('')
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)
    expect(body.context).toEqual({ route: '/applications/5', entity: { type: 'application', id: 5 }, language: 'en' })

    expect(screen.getByRole('status')).toHaveTextContent('Thinking…')
    stream.send({ type: 'status', tool: 'update_application' })
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Updating the application…'))

    stream.send({ type: 'token', text: 'Moved to Interviewing.' })
    stream.send({ type: 'done', mutated: true })
    stream.close()
    expect(await screen.findByText('Moved to Interviewing.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('status')).toBeEmptyDOMElement())
  })

  describe('files', () => {
    const pdf = () => new File(['%PDF'], 'cv.pdf', { type: 'application/pdf' })
    const uploaded = (id = 9, name = 'cv.pdf') => jsonResponse(makeAttachment({ id, original_name: name }), 201)
    const attach = () => screen.getByLabelText('Attach file')

    it('uploads a picked file and sends its id with the message', async () => {
      const fetchMock = mockFetch(uploaded(), sseResponse({ type: 'done', mutated: false }))
      renderBubble()
      await openPanel()

      await userEvent.upload(attach(), pdf())
      expect(await screen.findByRole('button', { name: 'Remove cv.pdf' })).toBeInTheDocument()
      const [uploadUrl, uploadInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
      expect(uploadUrl).toBe('/api/attachments/')
      expect((uploadInit.body as FormData).get('application')).toBeNull()

      await userEvent.type(input(), 'Read it{Enter}')
      const chat = JSON.parse((fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body as string)
      expect(chat.attachment_ids).toEqual([9])
      expect(screen.queryByRole('button', { name: 'Remove cv.pdf' })).not.toBeInTheDocument()
      expect(await screen.findByText('cv.pdf')).toBeInTheDocument()
    })

    it('sends a file without any text', async () => {
      const fetchMock = mockFetch(uploaded(), sseResponse({ type: 'done', mutated: false }))
      renderBubble()
      await openPanel()
      await userEvent.upload(attach(), pdf())
      await screen.findByRole('button', { name: 'Remove cv.pdf' })
      await userEvent.click(screen.getByRole('button', { name: 'Send' }))
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    })

    it('uploads an image pasted into the input', async () => {
      const fetchMock = mockFetch(uploaded(9, 'shot.png'))
      renderBubble()
      await openPanel()
      fireEvent.paste(input(), { clipboardData: { files: [new File(['x'], 'shot.png', { type: 'image/png' })] } })
      expect(await screen.findByRole('button', { name: 'Remove shot.png' })).toBeInTheDocument()
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('uploads a file dropped on the panel', async () => {
      mockFetch(uploaded())
      renderBubble()
      const panel = await openPanel()
      fireEvent.drop(panel, { dataTransfer: { files: [pdf()] } })
      expect(await screen.findByRole('button', { name: 'Remove cv.pdf' })).toBeInTheDocument()
    })

    it('blocks sending while a file uploads', async () => {
      let finish!: (response: Response) => void
      vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => (finish = resolve))))
      renderBubble()
      await openPanel()
      await userEvent.upload(attach(), pdf())
      await userEvent.type(input(), 'Read it')
      expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
      expect(screen.getByText('Uploading…')).toBeInTheDocument()
      finish(uploaded())
      await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled())
    })

    it('refuses a file the chat cannot read without uploading it', async () => {
      const fetchMock = mockFetch()
      renderBubble()
      await openPanel()
      fireEvent.drop(screen.getByRole('dialog'), { dataTransfer: { files: [new File(['x'], 'a.docx', { type: 'application/msword' })] } })
      expect(await screen.findByText('Only PDFs and images can be sent to the chat.')).toBeInTheDocument()
      expect(fetchMock).not.toHaveBeenCalled()
      expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    })

    it('limits the files of one message', async () => {
      const fetchMock = mockFetch(...[1, 2, 3, 4, 5].map((id) => uploaded(id, `f${id}.pdf`)))
      renderBubble()
      await openPanel()
      const files = [1, 2, 3, 4, 5, 6].map((id) => new File(['x'], `f${id}.pdf`, { type: 'application/pdf' }))
      fireEvent.drop(screen.getByRole('dialog'), { dataTransfer: { files } })
      expect(await screen.findByText('At most 5 files per message.')).toBeInTheDocument()
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(5))
    })

    it('shows a failed upload and does not send it', async () => {
      const fetchMock = mockFetch(jsonResponse({ file: ['nope'] }, 400), sseResponse({ type: 'done', mutated: false }))
      renderBubble()
      await openPanel()
      await userEvent.upload(attach(), pdf())
      expect(await screen.findByText('The file could not be uploaded.')).toBeInTheDocument()
      await userEvent.type(input(), 'Hi{Enter}')
      const chat = JSON.parse((fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body as string)
      expect(chat.attachment_ids).toBeUndefined()
    })

    it('removes a file before sending, also from the server', async () => {
      const fetchMock = mockFetch(uploaded(), new Response(null, { status: 204 }), sseResponse({ type: 'done', mutated: false }))
      renderBubble()
      await openPanel()
      await userEvent.upload(attach(), pdf())
      await userEvent.click(await screen.findByRole('button', { name: 'Remove cv.pdf' }))
      const [url, init] = fetchMock.mock.calls[1] as unknown as [string, RequestInit]
      expect(url).toBe('/api/attachments/9/')
      expect(init.method).toBe('DELETE')
      await userEvent.type(input(), 'Hi{Enter}')
      const chat = JSON.parse((fetchMock.mock.calls[2] as unknown as [string, RequestInit])[1].body as string)
      expect(chat.attachment_ids).toBeUndefined()
    })

    it('a new conversation deletes the files that were not sent', async () => {
      const fetchMock = mockFetch(uploaded(), new Response(null, { status: 204 }))
      renderBubble()
      await openPanel()
      await userEvent.upload(attach(), pdf())
      await screen.findByRole('button', { name: 'Remove cv.pdf' })
      await userEvent.click(screen.getByRole('button', { name: 'New conversation' }))
      expect(screen.queryByRole('button', { name: 'Remove cv.pdf' })).not.toBeInTheDocument()
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
      expect((fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].method).toBe('DELETE')
    })

    it('never deletes a file that was sent', async () => {
      const fetchMock = mockFetch(uploaded(), sseResponse({ type: 'done', mutated: false }))
      renderBubble()
      await openPanel()
      await userEvent.upload(attach(), pdf())
      await screen.findByRole('button', { name: 'Remove cv.pdf' })
      await userEvent.type(input(), 'Read it{Enter}')
      await userEvent.click(screen.getByRole('button', { name: 'New conversation' }))
      const calls = fetchMock.mock.calls as unknown as [string, RequestInit][]
      expect(calls.some(([, init]) => init.method === 'DELETE')).toBe(false)
    })
  })

  it('falls back to a generic status for an unknown tool', async () => {
    const stream = sseStream()
    mockFetch(stream.response)
    renderBubble()
    await openPanel()
    await userEvent.type(input(), 'Hi{Enter}')
    stream.send({ type: 'status', tool: 'brand_new_tool' })
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Working…'))
    stream.close()
  })

  it('keeps Shift+Enter as a new line', async () => {
    const fetchMock = mockFetch()
    renderBubble()
    await openPanel()
    await userEvent.type(input(), 'one{Shift>}{Enter}{/Shift}two')
    expect(input()).toHaveValue('one\ntwo')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('shows a translated error', async () => {
    mockFetch(jsonResponse({ detail: 'x', code: 'not_configured' }, 503))
    renderBubble()
    await openPanel()
    await userEvent.type(input(), 'Hi{Enter}')
    expect(await screen.findByText(/set ANTHROPIC_API_KEY on the server/)).toBeInTheDocument()
  })

  it('falls back to a generic error for an unknown code', async () => {
    mockFetch(sseResponse({ type: 'error', code: 'mystery', message: 'x' }, { type: 'done', mutated: false }))
    renderBubble()
    await openPanel()
    await userEvent.type(input(), 'Hi{Enter}')
    expect(await screen.findByText('Something went wrong. Try again.')).toBeInTheDocument()
  })

  it('starts a new conversation', async () => {
    mockFetch(sseResponse({ type: 'token', text: 'Reply' }, { type: 'done', mutated: false }))
    renderBubble()
    await openPanel()
    await userEvent.type(input(), 'Hi{Enter}')
    expect(await screen.findByText('Reply')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'New conversation' }))
    expect(screen.queryByText('Reply')).not.toBeInTheDocument()
    expect(screen.getByText(/I can search, create and edit records/)).toBeInTheDocument()
  })

  it('speaks Spanish and sends the language', async () => {
    await i18n.changeLanguage('es')
    const fetchMock = mockFetch(sseResponse({ type: 'done', mutated: false }))
    renderBubble()
    await userEvent.click(screen.getByRole('button', { name: 'Asistente' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Mensaje' }), 'Hola{Enter}')
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)
    expect(body.context.language).toBe('es')
  })

  describe('message length', () => {
    it('always shows a gray counter', async () => {
      renderBubble()
      await openPanel()
      expect(input()).not.toHaveAttribute('maxLength')
      const counter = screen.getByText('0 / 10,000')
      expect(counter).toHaveClass('text-slate-500')
      await userEvent.type(input(), 'abc')
      expect(screen.getByText('3 / 10,000')).toHaveClass('text-slate-500')
    })

    it('turns amber near the limit', async () => {
      renderBubble()
      await openPanel()
      await userEvent.click(input())
      await userEvent.paste('x'.repeat(9000))
      const counter = screen.getByText('9,000 / 10,000')
      expect(counter).toHaveClass('text-amber-700')
      expect(input()).not.toHaveAttribute('aria-invalid', 'true')
    })

    it('turns red over the limit, keeps the paste and blocks sending', async () => {
      const fetchMock = mockFetch()
      renderBubble()
      await openPanel()
      await userEvent.click(input())
      await userEvent.paste('x'.repeat(10001))
      expect(input()).toHaveValue('x'.repeat(10001))
      expect(screen.getByText('10,001 / 10,000')).toHaveClass('text-red-700')
      expect(input()).toHaveAttribute('aria-invalid', 'true')
      expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
      await userEvent.type(input(), '{Enter}')
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('allows exactly the limit', async () => {
      renderBubble()
      await openPanel()
      await userEvent.click(input())
      await userEvent.paste('x'.repeat(10000))
      expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled()
    })
  })

  describe('markdown', () => {
    async function reply(text: string) {
      mockFetch(sseResponse({ type: 'token', text }, { type: 'done', mutated: false }))
      renderBubble()
      const panel = await openPanel()
      await userEvent.type(input(), 'Hi{Enter}')
      await waitFor(() => expect(screen.getByRole('status')).toBeEmptyDOMElement())
      return panel
    }

    it('renders bold text, nested lists and inline code in assistant replies', async () => {
      const panel = await reply('Two **open** offers:\n\n- Acme\n  - `offer`\n- Globex')
      expect(screen.getByText('open').tagName).toBe('STRONG')
      expect(screen.getByText('offer').tagName).toBe('CODE')
      const lists = within(panel).getAllByRole('list')
      expect(lists.some((list) => within(list).queryAllByRole('listitem').some((item) => item.textContent?.startsWith('Acme')))).toBe(true)
      expect(screen.getByText('Globex').closest('li')).toBeInTheDocument()
    })

    it('renders tables from GFM', async () => {
      await reply('| Company | Status |\n| --- | --- |\n| Acme | Applied |')
      expect(screen.getByRole('table')).toBeInTheDocument()
      expect(screen.getByRole('cell', { name: 'Applied' })).toBeInTheDocument()
    })

    it('opens links in a new tab', async () => {
      await reply('See [the posting](https://example.com/job).')
      const link = screen.getByRole('link', { name: 'the posting' })
      expect(link).toHaveAttribute('href', 'https://example.com/job')
      expect(link).toHaveAttribute('target', '_blank')
      expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    })

    it('never renders raw HTML from a reply', async () => {
      const panel = await reply('Hi <script>window.pwned = 1</script><img src="x" onerror="window.pwned = 1"> there')
      expect(panel.querySelector('script')).toBeNull()
      expect(panel.querySelector('img')).toBeNull()
      expect((window as unknown as { pwned?: number }).pwned).toBeUndefined()
    })

    it('renders partial markdown while it streams in', async () => {
      const stream = sseStream()
      mockFetch(stream.response)
      renderBubble()
      await openPanel()
      await userEvent.type(input(), 'Hi{Enter}')
      stream.send({ type: 'token', text: '- **Acme' })
      expect(await screen.findByText(/Acme/)).toBeInTheDocument()
      stream.send({ type: 'token', text: '** applied\n- `x' })
      await waitFor(() => expect(screen.getByText('Acme').tagName).toBe('STRONG'))
      stream.close()
    })

    it('keeps user messages as plain text', async () => {
      mockFetch(sseResponse({ type: 'done', mutated: false }))
      renderBubble()
      await openPanel()
      await userEvent.type(input(), 'Make it **bold**{Enter}')
      expect(screen.getByText('Make it **bold**')).toBeInTheDocument()
      expect(document.querySelector('strong')).toBeNull()
    })
  })

  describe('expanded mode', () => {
    const expandButton = () => screen.getByRole('button', { name: 'Expand assistant' })
    const collapseButton = () => screen.getByRole('button', { name: 'Collapse assistant' })

    async function chatWithReply() {
      mockFetch(sseResponse({ type: 'token', text: 'Reply' }, { type: 'done', mutated: false }))
      renderBubble()
      await openPanel()
      await userEvent.type(input(), 'Hi{Enter}')
      expect(await screen.findByText('Reply')).toBeInTheDocument()
    }

    it('toggles between the compact panel and a modal dialog', async () => {
      await chatWithReply()
      const panel = screen.getByRole('dialog', { name: 'Assistant' })
      expect(panel).not.toHaveAttribute('aria-modal')

      await userEvent.click(expandButton())
      const dialog = screen.getByRole('dialog', { name: 'Assistant' })
      expect(dialog).toBe(panel)
      expect(dialog).toHaveAttribute('aria-modal', 'true')
      expect(collapseButton()).toHaveFocus()
      expect(screen.getByText('Reply')).toBeInTheDocument()

      await userEvent.click(collapseButton())
      expect(screen.getByRole('dialog', { name: 'Assistant' })).not.toHaveAttribute('aria-modal')
      expect(expandButton()).toBeInTheDocument()
      expect(screen.getByText('Reply')).toBeInTheDocument()
    })

    it('collapses on a backdrop click without losing messages', async () => {
      await chatWithReply()
      await userEvent.click(expandButton())
      await userEvent.click(screen.getByTestId('assistant-backdrop'))
      expect(screen.getByRole('dialog', { name: 'Assistant' })).not.toHaveAttribute('aria-modal')
      expect(screen.queryByTestId('assistant-backdrop')).not.toBeInTheDocument()
      expect(screen.getByText('Reply')).toBeInTheDocument()
      expect(input()).toHaveFocus()
    })

    it('collapses on Escape instead of closing the chat', async () => {
      await chatWithReply()
      await userEvent.click(expandButton())
      await userEvent.keyboard('{Escape}')
      expect(screen.getByRole('dialog', { name: 'Assistant' })).not.toHaveAttribute('aria-modal')
      expect(screen.getByText('Reply')).toBeInTheDocument()

      await userEvent.keyboard('{Escape}')
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('keeps focus inside the dialog while expanded', async () => {
      renderBubble()
      await openPanel()
      await userEvent.click(expandButton())
      const dialog = screen.getByRole('dialog', { name: 'Assistant' })
      for (let i = 0; i < 6; i++) {
        await userEvent.tab()
        expect(dialog).toContainElement(document.activeElement as HTMLElement)
      }
      await userEvent.tab({ shift: true })
      expect(dialog).toContainElement(document.activeElement as HTMLElement)
    })

    it('closes the chat entirely with the close button', async () => {
      await chatWithReply()
      await userEvent.click(expandButton())
      await userEvent.click(screen.getByRole('button', { name: 'Close assistant' }))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(screen.queryByTestId('assistant-backdrop')).not.toBeInTheDocument()
    })

    it('keeps streaming a reply across toggles', async () => {
      const stream = sseStream()
      mockFetch(stream.response)
      renderBubble()
      await openPanel()
      await userEvent.type(input(), 'Hi{Enter}')
      stream.send({ type: 'token', text: 'First part' })
      expect(await screen.findByText('First part')).toBeInTheDocument()

      await userEvent.click(expandButton())
      stream.send({ type: 'token', text: ', second part' })
      expect(await screen.findByText('First part, second part')).toBeInTheDocument()

      await userEvent.click(collapseButton())
      stream.send({ type: 'token', text: ', done.' })
      stream.send({ type: 'done', mutated: false })
      stream.close()
      expect(await screen.findByText('First part, second part, done.')).toBeInTheDocument()
      await waitFor(() => expect(screen.getByRole('status')).toBeEmptyDOMElement())
    })

    it('speaks Spanish', async () => {
      await i18n.changeLanguage('es')
      renderBubble()
      await userEvent.click(screen.getByRole('button', { name: 'Asistente' }))
      await userEvent.click(screen.getByRole('button', { name: 'Ampliar asistente' }))
      expect(screen.getByRole('button', { name: 'Reducir asistente' })).toBeInTheDocument()
    })
  })

  it('explains a busy thread', async () => {
    mockFetch(jsonResponse({ detail: 'x', code: 'busy' }, 409))
    renderBubble()
    await openPanel()
    await userEvent.type(input(), 'Hi{Enter}')
    expect(await screen.findByText(/still working on another reply/)).toBeInTheDocument()
  })

  describe('opening a saved conversation', () => {
    const threadId = '22222222-2222-4222-8222-222222222222'
    const saved = [
      { id: 'a', role: 'user' as const, text: 'Earlier question', attachments: [{ id: 3, name: 'offer.pdf' }] },
      { id: 'b', role: 'assistant' as const, text: 'Earlier answer' },
    ]

    it('shows its history expanded and continues the same thread', async () => {
      const fetchMock = mockFetch(sseResponse({ type: 'token', text: 'Follow-up answer' }, { type: 'done', mutated: false }))
      renderBubble()
      act(() => openConversation({ threadId, messages: saved }))

      const dialog = screen.getByRole('dialog', { name: 'Assistant' })
      expect(dialog).toHaveAttribute('aria-modal', 'true')
      expect(within(dialog).getByText('Earlier question')).toBeInTheDocument()
      expect(within(dialog).getByText('offer.pdf')).toBeInTheDocument()
      expect(within(dialog).getByText('Earlier answer')).toBeInTheDocument()

      await userEvent.type(input(), 'And then?{Enter}')
      expect(await screen.findByText('Follow-up answer')).toBeInTheDocument()
      const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)
      expect(body.thread_id).toBe(threadId)
    })

    it('starts afresh when the conversation on screen is deleted elsewhere', async () => {
      const fetchMock = mockFetch(sseResponse({ type: 'done', mutated: false }))
      renderBubble()
      act(() => openConversation({ threadId, messages: saved }))
      act(() => conversationDeleted('33333333-3333-4333-8333-333333333333'))
      expect(screen.getByText('Earlier answer')).toBeInTheDocument()

      act(() => conversationDeleted(threadId))
      expect(screen.queryByText('Earlier answer')).not.toBeInTheDocument()
      await userEvent.type(input(), 'Hi{Enter}')
      const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)
      expect(body.thread_id).not.toBe(threadId)
    })

    it('opens on a fresh thread when another page asks for a new conversation', async () => {
      const fetchMock = mockFetch(sseResponse({ type: 'done', mutated: false }))
      renderBubble()
      act(() => openConversation({ threadId, messages: saved }))
      await userEvent.click(screen.getByRole('button', { name: 'Close assistant' }))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

      act(() => newConversation())
      const dialog = screen.getByRole('dialog', { name: 'Assistant' })
      expect(within(dialog).queryByText('Earlier answer')).not.toBeInTheDocument()
      expect(input()).toHaveFocus()
      await userEvent.type(input(), 'Hi{Enter}')
      const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)
      expect(body.thread_id).not.toBe(threadId)
    })

    it('starts a fresh thread again with New conversation', async () => {
      const fetchMock = mockFetch(sseResponse({ type: 'done', mutated: false }))
      renderBubble()
      act(() => openConversation({ threadId, messages: saved }))
      await userEvent.click(screen.getByRole('button', { name: 'New conversation' }))
      expect(screen.queryByText('Earlier answer')).not.toBeInTheDocument()
      await userEvent.type(input(), 'Hi{Enter}')
      const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)
      expect(body.thread_id).not.toBe(threadId)
    })
  })
})
