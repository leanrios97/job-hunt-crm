import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { paginated } from '../../../../test/fixtures'
import { makeIdea, makeTopic, mockApi, renderContent } from '../../testing'
import { IdeasTab } from './IdeasTab'
import { chooseOption } from '../../../../test/select'

const base = {
  'GET /api/content/topics/': paginated([makeTopic({ id: 1, name: 'n8n' })]),
}

const renderTab = () => renderContent(<IdeasTab projectId={1} />, { routes: [{ path: '/content/pieces/:id', element: <p>Página de la pieza</p> }] })
const row = (title: string) => within(screen.getByText(title).closest('li') as HTMLElement)

describe('IdeasTab', () => {
  it('lists the ideas of the project with their status', async () => {
    const api = mockApi({
      ...base,
      'GET /api/content/ideas/': paginated([makeIdea({ id: 1, title: 'Idea A' }), makeIdea({ id: 2, title: 'Idea B', status: 'accepted' })]),
    })
    renderTab()
    expect(await screen.findByText('Idea A')).toBeInTheDocument()
    expect(row('Idea A').getByText('Propuesta')).toBeInTheDocument()
    expect(row('Idea B').getByText('Aceptada')).toBeInTheDocument()
    expect(api.urls().some((u) => u.startsWith('/api/content/ideas/?') && u.includes('project=1'))).toBe(true)
  })

  it('filters by status through the API', async () => {
    const api = mockApi({ ...base, 'GET /api/content/ideas/': paginated([makeIdea()]) })
    const user = userEvent.setup()
    renderTab()
    await screen.findByText('Idea de prueba')
    await chooseOption(user, screen.getByLabelText('Estado'), 'Aceptada')
    await waitFor(() => expect(api.urls().some((u) => u.includes('status=accepted'))).toBe(true))
  })

  it('shows the empty state', async () => {
    mockApi({ ...base, 'GET /api/content/ideas/': paginated([]) })
    renderTab()
    expect(await screen.findByText('Todavía no hay ideas en este proyecto.')).toBeInTheDocument()
  })

  it('creates an idea by hand with an optional topic', async () => {
    const api = mockApi({ ...base, 'GET /api/content/ideas/': paginated([]), 'POST /api/content/ideas/': makeIdea({ id: 9 }) })
    const user = userEvent.setup()
    renderTab()
    await user.click(await screen.findByRole('button', { name: 'Nueva idea' }))
    const dialog = within(screen.getByRole('dialog'))
    await user.type(dialog.getByLabelText('Título'), 'Automatizar facturas')
    await user.type(dialog.getByLabelText('Descripción breve'), 'Reel de 30 segundos')
    await chooseOption(user, dialog.getByLabelText('Tema'), 'n8n')
    await user.click(dialog.getByRole('button', { name: 'Guardar' }))

    await waitFor(() =>
      expect(api.writes()).toEqual([
        { method: 'POST', url: '/api/content/ideas/', body: { project: 1, title: 'Automatizar facturas', description: 'Reel de 30 segundos', topic: 1 } },
      ]),
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('accepts and discards a proposed idea', async () => {
    const api = mockApi({
      ...base,
      'GET /api/content/ideas/': paginated([makeIdea({ id: 1, title: 'Idea A' })]),
      'PATCH /api/content/ideas/1/': makeIdea(),
    })
    const user = userEvent.setup()
    renderTab()
    await screen.findByText('Idea A')
    await user.click(row('Idea A').getByRole('button', { name: 'Aceptar' }))
    await waitFor(() => expect(api.writes().at(-1)).toEqual({ method: 'PATCH', url: '/api/content/ideas/1/', body: { status: 'accepted' } }))
    await user.click(row('Idea A').getByRole('button', { name: 'Descartar' }))
    await waitFor(() => expect(api.writes().at(-1)).toEqual({ method: 'PATCH', url: '/api/content/ideas/1/', body: { status: 'discarded' } }))
  })

  it('converts an idea into a piece and opens the new piece', async () => {
    const api = mockApi({
      ...base,
      'GET /api/content/ideas/': paginated([makeIdea({ id: 3, title: 'Idea A', status: 'accepted' })]),
      'POST /api/content/ideas/3/convert/': { id: 77, title: 'Idea A' },
    })
    const user = userEvent.setup()
    const { router } = renderTab()
    await screen.findByText('Idea A')
    await user.click(row('Idea A').getByRole('button', { name: 'Convertir en pieza' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/content/pieces/77'))
    expect(api.writes()).toEqual([{ method: 'POST', url: '/api/content/ideas/3/convert/', body: {} }])
    expect(await screen.findByText('Página de la pieza')).toBeInTheDocument()
  })

  it('reports a failed conversion in Spanish and stays on the list', async () => {
    mockApi({
      ...base,
      'GET /api/content/ideas/': paginated([makeIdea({ id: 3, title: 'Idea A' })]),
      'POST /api/content/ideas/3/convert/': () => new Response(JSON.stringify({ detail: 'A converted idea cannot be converted.' }), { status: 400, headers: { 'Content-Type': 'application/json' } }),
    })
    const user = userEvent.setup()
    const { router } = renderTab()
    await screen.findByText('Idea A')
    await user.click(row('Idea A').getByRole('button', { name: 'Convertir en pieza' }))
    expect(await screen.findByText('Una idea convertida no se puede convertir.')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/x')
  })

  it('links a converted idea to its piece and offers no more actions', async () => {
    mockApi({ ...base, 'GET /api/content/ideas/': paginated([makeIdea({ id: 4, title: 'Idea C', status: 'converted', converted_piece: 9 })]) })
    renderTab()
    await screen.findByText('Idea C')
    expect(row('Idea C').getByRole('link', { name: 'Ver pieza' })).toHaveAttribute('href', '/content/pieces/9')
    expect(row('Idea C').queryByRole('button', { name: 'Convertir en pieza' })).not.toBeInTheDocument()
    expect(row('Idea C').queryByRole('button', { name: 'Aceptar' })).not.toBeInTheDocument()
  })

  it('does not offer an AI proposal button yet', async () => {
    mockApi({ ...base, 'GET /api/content/ideas/': paginated([]) })
    renderTab()
    await screen.findByText('Todavía no hay ideas en este proyecto.')
    expect(screen.queryByRole('button', { name: /bIAb/i })).not.toBeInTheDocument()
  })
})
