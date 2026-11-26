import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Choices } from '../../../catalogs'
import i18n from '../../../../shared/i18n'
import { jsonResponse, makeApplication, makeChoices, makeStatusChoice, paginated } from '../../../../test/fixtures'
import { ApplicationsBoard, COLLAPSED_STORAGE_KEY } from './ApplicationsBoard'
import { buildAnnouncements } from './dnd'

const apps = [
  makeApplication({
    id: 1,
    position_title: 'Backend Engineer',
    company_name: 'Acme',
    status: 'applied',
    stage_reached: 'hr_interview',
    days_since_last_contact: 21,
    is_stale: true,
    contacts_detail: [{ id: 5, full_name: 'Ana Torres', role: 'Recruiter', email: '' }],
  }),
  makeApplication({ id: 2, position_title: 'Data Engineer', company_name: 'Globex', status: 'offer' }),
  makeApplication({ id: 3, position_title: 'SRE', company_name: 'Initech', status: 'rejected' }),
]

type FetchArgs = [url: string, init?: RequestInit]
let choices: Choices
let fetchMock: ReturnType<typeof vi.fn<(...args: FetchArgs) => Promise<Response>>>

function renderBoard(filters: Record<string, string | string[]> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ApplicationsBoard filters={filters} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const column = (name: RegExp | string) => screen.getByRole('region', { name })

beforeEach(() => {
  choices = makeChoices()
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/choices/')) return jsonResponse(choices)
    if (!init?.method || init.method === 'GET') return jsonResponse(paginated(apps))
    throw new Error(`unexpected ${init.method} ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => vi.unstubAllGlobals())

describe('ApplicationsBoard', () => {
  it('loads every matching application in one request, forwarding filters', async () => {
    renderBoard({ search: 'eng', company: '10', status: ['applied'] })
    await screen.findByText('Backend Engineer')
    const url = String(fetchMock.mock.calls.find(([u]) => u.startsWith('/api/applications/'))![0])
    expect(url).toContain('page_size=500')
    expect(url).toContain('search=eng')
    expect(url).toContain('company=10')
    expect(url).toContain('status=applied')
    expect(url).not.toMatch(/[?&]page=/)
  })

  it('renders one column per status in workflow order with translated headers and counts', async () => {
    renderBoard()
    await screen.findByText('Backend Engineer')
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(headings).toEqual([
      'Draft0',
      'Applied1',
      'In review0',
      'Interviewing0',
      'Technical test0',
      'Offer1',
      'Hired0',
      'Rejected1',
      'Ghosted0',
      'Withdrawn0',
    ])
    expect(within(column(/^Applied/)).getByText('Backend Engineer')).toBeInTheDocument()
    expect(within(column(/^Offer/)).getByText('Data Engineer')).toBeInTheDocument()
    expect(within(column(/^Rejected/)).getByText('SRE')).toBeInTheDocument()
  })

  it('translates column headers into Spanish', async () => {
    await i18n.changeLanguage('es')
    renderBoard()
    await screen.findByText('Backend Engineer')
    expect(column(/^Postulado/)).toBeInTheDocument()
    expect(column(/^En entrevistas/)).toBeInTheDocument()
    expect(column(/^Sin respuesta/)).toBeInTheDocument()
  })

  it('shows card details and links to the application', async () => {
    renderBoard()
    const card = (await screen.findByText('Backend Engineer')).closest('article')!
    expect(within(card).getByText('Acme')).toBeInTheDocument()
    expect(within(card).getByText('HR interview')).toBeInTheDocument()
    expect(within(card).getByText('Ana Torres')).toBeInTheDocument()
    expect(within(card).getByText('21 days since last contact')).toBeInTheDocument()
    expect(within(card).getByRole('img', { name: /no contact for 21 days/i })).toBeInTheDocument()
    expect(within(card).getByRole('link', { name: 'Backend Engineer' })).toHaveAttribute('href', '/applications/1')
  })

  it('moves a card with the "move to" menu, sending a PATCH and updating optimistically', async () => {
    let resolvePatch: (r: Response) => void = () => {}
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/choices/')) return jsonResponse(choices)
      if (init?.method === 'PATCH') return new Promise<Response>((r) => (resolvePatch = r))
      return jsonResponse(paginated(apps))
    })
    const user = userEvent.setup()
    renderBoard()
    await screen.findByText('Backend Engineer')

    await user.click(screen.getByRole('button', { name: 'Move Backend Engineer to' }))
    await user.click(screen.getByRole('menuitem', { name: 'Interviewing' }))

    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH')!
    expect(patch[0]).toBe('/api/applications/1/')
    expect(JSON.parse(String(patch[1]!.body))).toEqual({ status: 'interviewing' })
    // Optimistic: the card is already in the new column before the server answers.
    expect(within(column(/^Interviewing/)).getByText('Backend Engineer')).toBeInTheDocument()
    resolvePatch(jsonResponse({ ...apps[0], status: 'interviewing' }))
  })

  it('rolls the card back and shows an error when the PATCH fails', async () => {
    let gets = 0
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/choices/')) return jsonResponse(choices)
      if (init?.method === 'PATCH') return jsonResponse({ detail: 'Server exploded' }, 500)
      // Refetches never settle, so only the client-side rollback can restore the card.
      return gets++ === 0 ? jsonResponse(paginated(apps)) : new Promise<Response>(() => {})
    })
    const user = userEvent.setup()
    renderBoard()
    await screen.findByText('Backend Engineer')

    await user.click(screen.getByRole('button', { name: 'Move Backend Engineer to' }))
    await user.click(screen.getByRole('menuitem', { name: 'Hired' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not move "Backend Engineer": Server exploded')
    await waitFor(() => expect(within(column(/^Applied/)).getByText('Backend Engineer')).toBeInTheDocument())
    expect(within(column(/^Hired/)).queryByText('Backend Engineer')).not.toBeInTheDocument()
  })

  it('collapses closed columns and remembers the choice', async () => {
    const user = userEvent.setup()
    const { unmount } = renderBoard()
    await screen.findByText('SRE')
    const toggle = screen.getByRole('button', { name: 'Collapse Rejected' })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await user.click(toggle)
    expect(screen.queryByText('SRE')).not.toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem(COLLAPSED_STORAGE_KEY)!)).toEqual(['rejected'])
    unmount()

    renderBoard()
    await screen.findByText('Backend Engineer')
    expect(screen.getByRole('button', { name: 'Expand Rejected' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('SRE')).not.toBeInTheDocument()
  })

  it('only offers collapse on closed columns that hold cards', async () => {
    renderBoard()
    await screen.findByText('Backend Engineer')
    expect(screen.queryByRole('button', { name: 'Collapse Applied' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Collapse Rejected' })).toBeInTheDocument()
    // An empty column is already a narrow strip: a toggle there would do nothing.
    expect(column(/^Withdrawn/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /(Collapse|Expand) Withdrawn/ })).not.toBeInTheDocument()
  })

  it('builds columns from the status catalog, including user-created statuses', async () => {
    choices.status.splice(2, 0, makeStatusChoice('on_hold', 'orange', { label: 'On hold', counts_as_active: true }))
    choices.status.push(makeStatusChoice('archived', 'zinc', { label: 'Archived', is_closed: true }))
    const archived = makeApplication({ id: 9, position_title: 'QA Lead', company_name: 'Umbrella', status: 'archived' })
    fetchMock.mockImplementation(async (url: string) => jsonResponse(url.startsWith('/api/choices/') ? choices : paginated([...apps, archived])))
    renderBoard()
    await screen.findByText('Backend Engineer')
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(headings.slice(0, 3)).toEqual(['Draft0', 'Applied1', 'On hold0'])
    expect(headings.at(-1)).toBe('Archived1')
    expect(screen.getByRole('button', { name: 'Collapse Archived' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Collapse On hold' })).not.toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Move Backend Engineer to' }))
    const menu = screen.getByRole('menu', { name: 'Move Backend Engineer to' })
    expect(within(menu).getByRole('menuitem', { name: 'On hold' })).toBeInTheDocument()
  })

  it('hides inactive statuses from the columns and the move menu', async () => {
    choices.status = choices.status.map((s) => (s.value === 'ghosted' || s.value === 'rejected' ? { ...s, is_active: false } : s))
    renderBoard()
    await screen.findByText('Backend Engineer')
    expect(screen.queryByRole('region', { name: /^Ghosted/ })).not.toBeInTheDocument()
    // Still shown while an application (SRE) sits in it.
    expect(column(/^Rejected/)).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Move Backend Engineer to' }))
    const menu = screen.getByRole('menu', { name: 'Move Backend Engineer to' })
    expect(within(menu).queryByRole('menuitem', { name: 'Ghosted' })).not.toBeInTheDocument()
    expect(within(menu).queryByRole('menuitem', { name: 'Rejected' })).not.toBeInTheDocument()
  })
})

describe('drag announcements', () => {
  const lookup = (id: string | number) => (id === 1 ? 'Backend Engineer' : String(id))
  const statusLabel = (key: string) => (key === 'offer' ? i18n.t('choices.status.offer') : key)
  type DragEvent = Parameters<ReturnType<typeof buildAnnouncements>['onDragEnd']>[0]
  const event = (overId?: string) => ({ active: { id: 1 }, over: overId ? { id: overId } : null }) as unknown as DragEvent

  it('describes drag progress in the active language', async () => {
    let a = buildAnnouncements(lookup, statusLabel)
    expect(a.onDragStart(event())).toBe('Picked up Backend Engineer.')
    expect(a.onDragOver(event('offer'))).toBe('Backend Engineer is over the Offer column.')
    expect(a.onDragEnd(event('offer'))).toBe('Backend Engineer was moved to Offer.')
    expect(a.onDragCancel(event())).toBe('Moving Backend Engineer was cancelled.')

    await i18n.changeLanguage('es')
    a = buildAnnouncements(lookup, statusLabel)
    expect(a.onDragEnd(event('offer'))).toBe('Backend Engineer se movió a Oferta.')
  })
})
