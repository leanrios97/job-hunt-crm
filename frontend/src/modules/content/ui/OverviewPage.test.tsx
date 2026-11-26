import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse } from '../../../test/fixtures'
import { mockApi, renderContent } from '../testing'
import { OverviewPage } from './OverviewPage'
import { chooseOption, optionLabels } from '../../../test/select'

const piece = (o: Record<string, unknown>) => ({ kind: 'piece', project: 1, project_name: 'Automatizaciones', topic: null, format: 'reel', production_date: null, overdue: false, ...o })
const variant = (o: Record<string, unknown>) => ({
  kind: 'variant',
  project: 2,
  project_name: 'Finanzas',
  platform: 'instagram',
  handle: '@leo',
  scheduled_at: null,
  published_at: null,
  overdue: false,
  ...o,
})

const roadmap = {
  week_start: '2026-11-02',
  week_end: '2026-11-08',
  to_produce: [
    piece({ id: 13, title: 'Guion viejo', production_date: '2026-10-28', overdue: true }),
    piece({ id: 11, title: 'Reel de n8n', format: 'photo', production_date: '2026-11-04' }),
    piece({ id: 17, title: 'Pieza sin fecha' }),
  ],
  drafts: [variant({ id: 24, piece: 16, piece_title: 'Borrador CRM', status: 'draft', platform: 'linkedin' })],
  scheduled: [
    variant({ id: 22, piece: 14, piece_title: 'Post atrasado', status: 'scheduled', platform: 'tiktok', scheduled_at: '2026-10-30T12:00:00Z', overdue: true }),
    variant({ id: 21, piece: 12, piece_title: 'Carrusel CRM', status: 'scheduled', scheduled_at: '2026-11-05T15:00:00Z' }),
  ],
  published: [
    variant({
      id: 31,
      piece: 15,
      piece_title: 'Reel publicado',
      project: 1,
      project_name: 'Automatizaciones',
      status: 'published',
      platform: 'youtube',
      scheduled_at: '2026-11-02T13:00:00Z',
      published_at: '2026-11-03T21:30:00Z',
    }),
  ],
}

const column = (name: string) => within(screen.getByRole('region', { name }))
const card = (title: string) => within(screen.getByRole('article', { name: title }))
const columnOfCard = (title: string) => screen.getByRole('article', { name: title }).closest('section')?.getAttribute('data-board-column')

// jsdom has no layout: give every column a box side by side, and every card a box inside its column,
// so dnd-kit's keyboard sensor can measure and detect collisions.
beforeEach(() => {
  const original = Element.prototype.getBoundingClientRect
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const col = this.closest('[data-board-column]')
    if (!col) return original.call(this)
    const left = Number(col.getAttribute('data-board-index')) * 300
    return col === this ? new DOMRect(left, 0, 280, 800) : new DOMRect(left + 10, 100, 260, 80)
  })
})

afterEach(() => vi.restoreAllMocks())

const tick = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

/** Picks a card up by its handle with the keyboard, moves it with the arrows and drops it. */
async function dragWithKeyboard(user: ReturnType<typeof userEvent.setup>, title: string, keys: string) {
  screen.getByRole('button', { name: `Arrastrar ${title}` }).focus()
  await user.keyboard('[Space]')
  await tick()
  for (const key of keys.split(' ').filter(Boolean)) {
    await user.keyboard(`[${key}]`)
    await tick()
  }
  await user.keyboard('[Space]')
  await tick()
}

const roadmapReads = (api: ReturnType<typeof mockApi>) => api.urls().filter((u) => u.startsWith('/api/content/roadmap/')).length

describe('OverviewPage board', () => {
  it('shows one column per real state with the cards of each', async () => {
    mockApi({ 'GET /api/content/roadmap/': roadmap })
    renderContent(<OverviewPage />)
    await screen.findByText('Reel de n8n')

    const produce = column('Por producir')
    expect(produce.getAllByRole('article').map((a) => a.getAttribute('aria-label'))).toEqual(['Guion viejo', 'Reel de n8n', 'Pieza sin fecha'])
    expect(card('Reel de n8n').getByText('Foto')).toBeInTheDocument()
    expect(card('Reel de n8n').getByText('Automatizaciones')).toBeInTheDocument()
    expect(card('Reel de n8n').getByText('04/11/2026')).toBeInTheDocument()
    expect(card('Pieza sin fecha').getByText('Sin fecha')).toBeInTheDocument()

    expect(column('Borrador').getByText('Borrador CRM')).toBeInTheDocument()
    expect(card('Borrador CRM').getByText(/LinkedIn · @leo/)).toBeInTheDocument()

    const scheduled = column('Programado')
    expect(scheduled.getByText('Carrusel CRM')).toBeInTheDocument()
    expect(card('Carrusel CRM').getByText('Finanzas')).toBeInTheDocument()
    expect(card('Carrusel CRM').getByText(/Instagram · @leo/)).toBeInTheDocument()
    expect(card('Carrusel CRM').getByText('05/11/2026 12:00')).toBeInTheDocument()

    expect(column('Publicado').getByText('Reel publicado')).toBeInTheDocument()
    expect(card('Reel publicado').getByText(/YouTube · @leo/)).toBeInTheDocument()
    expect(card('Reel publicado').getByText('03/11/2026 18:30')).toBeInTheDocument()

    expect(screen.queryByRole('region', { name: 'Atrasado' })).not.toBeInTheDocument()
    expect(screen.getByText(/02\/11\/2026/)).toBeInTheDocument()
    expect(screen.getByText(/08\/11\/2026/)).toBeInTheDocument()
  })

  it('flags overdue cards with a badge instead of a column', async () => {
    mockApi({ 'GET /api/content/roadmap/': roadmap })
    renderContent(<OverviewPage />)
    await screen.findByText('Reel de n8n')
    expect(card('Guion viejo').getByText('Atrasado')).toBeInTheDocument()
    expect(card('Post atrasado').getByText('Atrasado')).toBeInTheDocument()
    expect(screen.getAllByText('Atrasado')).toHaveLength(2)
    expect(card('Reel de n8n').queryByText('Atrasado')).not.toBeInTheDocument()
  })

  it('links every card to its piece and offers "produced" only on pieces', async () => {
    mockApi({ 'GET /api/content/roadmap/': roadmap })
    renderContent(<OverviewPage />)
    await screen.findByText('Reel de n8n')
    expect(card('Reel de n8n').getByRole('link', { name: 'Abrir pieza' })).toHaveAttribute('href', '/content/pieces/11')
    expect(card('Carrusel CRM').getByRole('link', { name: 'Abrir pieza' })).toHaveAttribute('href', '/content/pieces/12')
    expect(card('Reel publicado').getByRole('link', { name: 'Abrir pieza' })).toHaveAttribute('href', '/content/pieces/15')
    expect(column('Por producir').getAllByRole('button', { name: 'Marcar como producida' })).toHaveLength(3)
    expect(column('Publicado').queryByRole('button', { name: 'Marcar como producida' })).not.toBeInTheDocument()
  })

  it('marks a piece as produced from its button', async () => {
    const api = mockApi({ 'GET /api/content/roadmap/': roadmap, 'PATCH /api/content/pieces/11/': { id: 11 } })
    const user = userEvent.setup()
    renderContent(<OverviewPage />)
    await screen.findByText('Reel de n8n')

    await user.click(card('Reel de n8n').getByRole('button', { name: 'Marcar como producida' }))

    await waitFor(() => expect(api.writes()).toEqual([{ method: 'PATCH', url: '/api/content/pieces/11/', body: { production_done: true } }]))
    expect(await screen.findByText('Pieza marcada como producida.')).toBeInTheDocument()
    await waitFor(() => expect(roadmapReads(api)).toBeGreaterThan(1))
  })

  it('dropping a piece on drafts marks it as produced', async () => {
    const api = mockApi({ 'GET /api/content/roadmap/': roadmap, 'PATCH /api/content/pieces/17/': { id: 17 } })
    const user = userEvent.setup()
    renderContent(<OverviewPage />)
    await screen.findByText('Pieza sin fecha')

    // A piece can only reach drafts: further arrows stay there.
    await dragWithKeyboard(user, 'Pieza sin fecha', 'ArrowRight ArrowRight')

    await waitFor(() => expect(api.writes()).toEqual([{ method: 'PATCH', url: '/api/content/pieces/17/', body: { production_done: true } }]))
    expect(await screen.findByText('Pieza marcada como producida.')).toBeInTheDocument()
    await waitFor(() => expect(roadmapReads(api)).toBeGreaterThan(1))
  })

  it('moving a draft to scheduled asks for the date, then saves it', async () => {
    const api = mockApi({ 'GET /api/content/roadmap/': roadmap, 'PATCH /api/content/variants/24/': { id: 24 } })
    const user = userEvent.setup()
    renderContent(<OverviewPage />)
    await screen.findByText('Borrador CRM')

    await dragWithKeyboard(user, 'Borrador CRM', 'ArrowRight')

    const dialog = within(await screen.findByRole('dialog', { name: 'Programar publicación' }))
    // The card waits in its new column while the date is asked.
    expect(columnOfCard('Borrador CRM')).toBe('scheduled')
    const input = dialog.getByLabelText(/Programada para/)
    expect(input).toHaveValue('')
    expect(input).toBeRequired()
    await user.click(dialog.getByRole('button', { name: 'Programar' }))
    expect(dialog.getByText('Este campo es obligatorio.')).toBeInTheDocument()
    expect(api.writes()).toEqual([])

    fireEvent.change(input, { target: { value: '2026-11-06T10:00' } })
    await user.click(dialog.getByRole('button', { name: 'Programar' }))

    await waitFor(() =>
      expect(api.writes()).toEqual([{ method: 'PATCH', url: '/api/content/variants/24/', body: { status: 'scheduled', scheduled_at: '2026-11-06T10:00:00' } }]),
    )
    expect(await screen.findByText('Publicación movida a Programado.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await waitFor(() => expect(roadmapReads(api)).toBeGreaterThan(1))
  })

  it('moving to published asks for the publication date, prefilled with now', async () => {
    const api = mockApi({ 'GET /api/content/roadmap/': roadmap, 'PATCH /api/content/variants/21/': { id: 21 } })
    const user = userEvent.setup()
    renderContent(<OverviewPage />)
    await screen.findByText('Carrusel CRM')

    await dragWithKeyboard(user, 'Carrusel CRM', 'ArrowRight')

    const dialog = within(await screen.findByRole('dialog', { name: 'Marcar como publicada' }))
    const input = dialog.getByLabelText(/Publicada el/)
    expect((input as HTMLInputElement).value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
    fireEvent.change(input, { target: { value: '2026-11-05T18:30' } })
    await user.click(dialog.getByRole('button', { name: 'Marcar publicada' }))

    await waitFor(() =>
      expect(api.writes()).toEqual([{ method: 'PATCH', url: '/api/content/variants/21/', body: { status: 'published', published_at: '2026-11-05T18:30:00' } }]),
    )
    expect(await screen.findByText('Publicación movida a Publicado.')).toBeInTheDocument()
  })

  it('moving back to drafts saves the status without asking', async () => {
    const api = mockApi({ 'GET /api/content/roadmap/': roadmap, 'PATCH /api/content/variants/22/': { id: 22 } })
    const user = userEvent.setup()
    renderContent(<OverviewPage />)
    await screen.findByText('Post atrasado')

    await dragWithKeyboard(user, 'Post atrasado', 'ArrowLeft')

    await waitFor(() => expect(api.writes()).toEqual([{ method: 'PATCH', url: '/api/content/variants/22/', body: { status: 'draft' } }]))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(await screen.findByText('Publicación movida a Borrador.')).toBeInTheDocument()
  })

  it('cancelling the date dialog returns the card to its column and saves nothing', async () => {
    const api = mockApi({ 'GET /api/content/roadmap/': roadmap })
    const user = userEvent.setup()
    renderContent(<OverviewPage />)
    await screen.findByText('Borrador CRM')

    await dragWithKeyboard(user, 'Borrador CRM', 'ArrowRight ArrowRight')
    const dialog = within(await screen.findByRole('dialog', { name: 'Marcar como publicada' }))
    expect(columnOfCard('Borrador CRM')).toBe('published')
    await user.click(dialog.getByRole('button', { name: 'Cancelar' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(columnOfCard('Borrador CRM')).toBe('draft')
    expect(api.writes()).toEqual([])
  })

  it('rejects drops on columns a card cannot reach', async () => {
    const api = mockApi({ 'GET /api/content/roadmap/': roadmap })
    const user = userEvent.setup()
    renderContent(<OverviewPage />)
    await screen.findByText('Borrador CRM')

    // A publication can never go back to production: the left arrow finds no target.
    await dragWithKeyboard(user, 'Borrador CRM', 'ArrowLeft')
    await tick()

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(columnOfCard('Borrador CRM')).toBe('draft')
    expect(api.writes()).toEqual([])
  })

  it('keeps the dialog open with the typed date and the field error when the save fails', async () => {
    let fail = true
    const api = mockApi({
      'GET /api/content/roadmap/': roadmap,
      'PATCH /api/content/variants/21/': () => (fail ? jsonResponse({ published_at: ['A published variant requires a publication date.'] }, 400) : { id: 21 }),
    })
    const user = userEvent.setup()
    renderContent(<OverviewPage />)
    await screen.findByText('Carrusel CRM')

    await dragWithKeyboard(user, 'Carrusel CRM', 'ArrowRight')
    const dialog = within(await screen.findByRole('dialog', { name: 'Marcar como publicada' }))
    const input = dialog.getByLabelText(/Publicada el/)
    fireEvent.change(input, { target: { value: '2026-11-05T18:30' } })
    await user.click(dialog.getByRole('button', { name: 'Marcar publicada' }))

    // The error sits on its field, inside the dialog, which stays open with what was typed.
    expect(await dialog.findByText('Una publicación publicada requiere fecha de publicación.')).toBeInTheDocument()
    expect(input).toHaveAccessibleDescription('Una publicación publicada requiere fecha de publicación.')
    expect(input).toHaveValue('2026-11-05T18:30')
    expect(api.writes()).toHaveLength(1)
    // Until a save succeeds the card is back where it was.
    expect(columnOfCard('Carrusel CRM')).toBe('scheduled')

    fail = false
    await user.click(dialog.getByRole('button', { name: 'Marcar publicada' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(api.writes()).toHaveLength(2)
    expect(await screen.findByText('Publicación movida a Publicado.')).toBeInTheDocument()
  })

  it('shows an error that belongs to no date field at the top of the dialog', async () => {
    mockApi({
      'GET /api/content/roadmap/': roadmap,
      'PATCH /api/content/variants/24/': () => jsonResponse({ account: ['The account must belong to the same project as the piece.'] }, 400),
    })
    const user = userEvent.setup()
    renderContent(<OverviewPage />)
    await screen.findByText('Borrador CRM')

    await dragWithKeyboard(user, 'Borrador CRM', 'ArrowRight')
    const dialog = within(await screen.findByRole('dialog', { name: 'Programar publicación' }))
    fireEvent.change(dialog.getByLabelText(/Programada para/), { target: { value: '2026-11-06T10:00' } })
    await user.click(dialog.getByRole('button', { name: 'Programar' }))

    expect(await dialog.findByRole('alert')).toHaveTextContent('La cuenta debe pertenecer al mismo proyecto que la pieza.')
    expect(columnOfCard('Borrador CRM')).toBe('draft')

    // Cancel still returns the card and closes the dialog.
    await user.click(dialog.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(columnOfCard('Borrador CRM')).toBe('draft')
  })

  it('offers a "move to" menu as an alternative to dragging, prefilling a future schedule', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-01T12:00:00Z'))
    try {
      mockApi({ 'GET /api/content/roadmap/': roadmap })
      const user = userEvent.setup()
      renderContent(<OverviewPage />)
      await screen.findByText('Reel publicado')

      const select = card('Reel publicado').getByRole('combobox', { name: 'Mover Reel publicado a' })
      // "Mover a…" is the placeholder of the closed select, not an option.
      expect(select).toHaveTextContent('Mover a…')
      expect(await optionLabels(user, select)).toEqual(['Borrador', 'Programado'])
      await chooseOption(user, select, 'scheduled')

      const dialog = within(await screen.findByRole('dialog', { name: 'Programar publicación' }))
      expect(dialog.getByLabelText(/Programada para/)).toHaveValue('2026-11-02T10:00')
    } finally {
      vi.useRealTimers()
    }
  })

  it('leaves the schedule empty when the previous one is already past', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-10T12:00:00Z'))
    try {
      mockApi({ 'GET /api/content/roadmap/': roadmap })
      const user = userEvent.setup()
      renderContent(<OverviewPage />)
      await screen.findByText('Reel publicado')

      await chooseOption(user, card('Reel publicado').getByRole('combobox', { name: 'Mover Reel publicado a' }), 'scheduled')
      const dialog = within(await screen.findByRole('dialog', { name: 'Programar publicación' }))
      const input = dialog.getByLabelText(/Programada para/)
      expect(input).toHaveValue('')
      expect(input).toBeRequired()
    } finally {
      vi.useRealTimers()
    }
  })

  it('prefills the publication date with the current time', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-05T21:30:00Z'))
    try {
      mockApi({ 'GET /api/content/roadmap/': roadmap })
      const user = userEvent.setup()
      renderContent(<OverviewPage />)
      await screen.findByText('Carrusel CRM')

      await chooseOption(user, card('Carrusel CRM').getByRole('combobox', { name: 'Mover Carrusel CRM a' }), 'published')
      const dialog = within(await screen.findByRole('dialog', { name: 'Marcar como publicada' }))
      expect(dialog.getByLabelText(/Publicada el/)).toHaveValue('2026-11-05T18:30')
    } finally {
      vi.useRealTimers()
    }
  })

  it('clears the publication date when a published card moves back', async () => {
    const api = mockApi({ 'GET /api/content/roadmap/': roadmap, 'PATCH /api/content/variants/31/': { id: 31 } })
    const user = userEvent.setup()
    renderContent(<OverviewPage />)
    await screen.findByText('Reel publicado')

    await chooseOption(user, card('Reel publicado').getByRole('combobox', { name: 'Mover Reel publicado a' }), 'draft')
    await waitFor(() =>
      expect(api.writes()).toEqual([{ method: 'PATCH', url: '/api/content/variants/31/', body: { status: 'draft', published_at: null } }]),
    )
  })

  it('refuses a second move of a card while its first one is saving', async () => {
    let release: (value: unknown) => void = () => {}
    const api = mockApi({
      'GET /api/content/roadmap/': roadmap,
      'PATCH /api/content/variants/22/': () => new Promise((resolve) => (release = resolve)),
    })
    const user = userEvent.setup()
    renderContent(<OverviewPage />)
    await screen.findByText('Post atrasado')

    const select = () => card('Post atrasado').getByRole('combobox', { name: 'Mover Post atrasado a' })
    await chooseOption(user, select(), 'draft')
    await waitFor(() => expect(api.writes()).toHaveLength(1))
    expect(columnOfCard('Post atrasado')).toBe('draft')

    // Every control of the card is off while the move saves: menu, handle and drag.
    expect(screen.getByRole('article', { name: 'Post atrasado' })).toHaveAttribute('aria-busy', 'true')
    expect(select()).toHaveAttribute('aria-disabled', 'true')
    expect(card('Post atrasado').getByRole('button', { name: 'Arrastrar Post atrasado' })).toHaveAttribute('aria-disabled', 'true')
    await chooseOption(user, select(), 'published')
    await dragWithKeyboard(user, 'Post atrasado', 'ArrowRight')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(api.writes()).toHaveLength(1)
    expect(columnOfCard('Post atrasado')).toBe('draft')

    release(jsonResponse({ id: 22 }))
    expect(await screen.findByText('Publicación movida a Borrador.')).toBeInTheDocument()
    await waitFor(() => expect(select()).not.toHaveAttribute('aria-disabled', 'true'))
  })

  it('a move saving on another card does not block the date dialog', async () => {
    mockApi({
      'GET /api/content/roadmap/': roadmap,
      'PATCH /api/content/variants/22/': () => new Promise(() => {}),
    })
    const user = userEvent.setup()
    renderContent(<OverviewPage />)
    await screen.findByText('Post atrasado')

    await chooseOption(user, card('Post atrasado').getByRole('combobox', { name: 'Mover Post atrasado a' }), 'draft')
    await chooseOption(user, card('Borrador CRM').getByRole('combobox', { name: 'Mover Borrador CRM a' }), 'scheduled')

    const dialog = within(await screen.findByRole('dialog', { name: 'Programar publicación' }))
    expect(dialog.getByRole('button', { name: 'Programar' })).toBeEnabled()
  })

  it('navigates between weeks through the URL and the API', async () => {
    const api = mockApi({ 'GET /api/content/roadmap/': roadmap })
    const user = userEvent.setup()
    const { router } = renderContent(<OverviewPage />)
    await screen.findByText('Reel de n8n')

    await user.click(screen.getByRole('button', { name: 'Semana siguiente' }))
    await waitFor(() => expect(api.urls()).toContain('/api/content/roadmap/?week=2026-11-09'))
    expect(router.state.location.search).toBe('?week=2026-11-09')

    await user.click(screen.getByRole('button', { name: 'Semana anterior' }))
    await waitFor(() => expect(router.state.location.search).toBe('?week=2026-11-02'))
    expect(api.urls()).toContain('/api/content/roadmap/?week=2026-11-02')

    await user.click(screen.getByRole('button', { name: 'Esta semana' }))
    await waitFor(() => expect(router.state.location.search).toBe(''))
  })

  it('shows an empty message per column', async () => {
    mockApi({ 'GET /api/content/roadmap/': { ...roadmap, to_produce: [], drafts: [], scheduled: [], published: [] } })
    renderContent(<OverviewPage />)
    expect(await screen.findByText('No hay piezas por producir.')).toBeInTheDocument()
    expect(screen.getByText('No hay borradores.')).toBeInTheDocument()
    expect(screen.getByText('No hay publicaciones programadas esta semana.')).toBeInTheDocument()
    expect(screen.getByText('Nada publicado esta semana.')).toBeInTheDocument()
  })

  it('shows the error with a retry button', async () => {
    let fail = true
    mockApi({
      'GET /api/content/roadmap/': () => (fail ? new Response('boom', { status: 500 }) : roadmap),
    })
    const user = userEvent.setup()
    renderContent(<OverviewPage />)
    expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
    fail = false
    await user.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText('Reel de n8n')).toBeInTheDocument()
  })

  it('exports the CSV of every project', async () => {
    mockApi({ 'GET /api/content/roadmap/': roadmap })
    renderContent(<OverviewPage />)
    await screen.findByText('Reel de n8n')
    expect(screen.getByRole('link', { name: 'Exportar CSV' })).toHaveAttribute('href', '/api/content/export.csv')
  })
})
