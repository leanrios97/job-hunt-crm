import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { paginated } from '../../../test/fixtures'
import { makeAccount, makePiece, makeProject, makeSnapshot, makeTopic, makeVariant, mockApi, renderContent } from '../testing'
import { PieceDetailPage } from './PieceDetailPage'

const stubs = (piece = makePiece({ id: 5, topic: 2, production_date: '2026-11-04' })) => ({
  'GET /api/content/pieces/5/': piece,
  'GET /api/content/projects/1/': makeProject(),
  'GET /api/content/topics/': paginated([makeTopic({ id: 2, name: 'n8n' })]),
  'GET /api/content/accounts/': paginated([makeAccount({ id: 3, platform: 'instagram', handle: '@demo_user' })]),
  'GET /api/content/variants/': paginated([
    makeVariant({ id: 9, piece: 5, account: 3, status: 'published', published_at: '2026-11-03T15:00:00Z', url: 'https://instagram.com/p/abc', caption: 'Mi primer reel' }),
  ]),
  'GET /api/content/metrics/': paginated([makeSnapshot({ id: 1, variant: 9, date: '2026-11-05', views: 400, likes: 20 })]),
})

const renderPage = () =>
  renderContent(<PieceDetailPage />, {
    path: '/content/pieces/:pieceId',
    at: '/content/pieces/5',
    routes: [{ path: '/content/projects/:projectId', element: <p>Proyecto</p> }],
  })

describe('PieceDetailPage', () => {
  it('shows the piece with its topic and every platform variant with its latest metrics', async () => {
    mockApi(stubs())
    renderPage()
    expect(await screen.findByRole('heading', { name: 'Reel de n8n' })).toBeInTheDocument()
    expect(await screen.findByText('n8n')).toBeInTheDocument()
    expect(screen.getByText('04/11/2026')).toBeInTheDocument()

    const variant = within((await screen.findByText('Instagram · @demo_user')).closest('li') as HTMLElement)
    expect(variant.getByText('Publicada')).toBeInTheDocument()
    expect(variant.getByText('Mi primer reel')).toBeInTheDocument()
    expect(variant.getByRole('link', { name: 'Abrir publicación' })).toHaveAttribute('href', 'https://instagram.com/p/abc')
    expect(await variant.findByText(/Última carga 05\/11\/2026/)).toBeInTheDocument()
    expect(variant.getByText(/Vistas: 400/)).toBeInTheDocument()
  })

  it('shows the format of the piece', async () => {
    mockApi(stubs(makePiece({ id: 5, format: 'photo' })))
    renderPage()
    await screen.findByRole('heading', { name: 'Reel de n8n' })
    expect(screen.getByText('Foto')).toBeInTheDocument()
  })

  it('shows the empty state when the piece has no variants', async () => {
    mockApi({ ...stubs(), 'GET /api/content/variants/': paginated([]) })
    renderPage()
    expect(await screen.findByText('Esta pieza todavía no tiene publicaciones.')).toBeInTheDocument()
  })

  it('toggles the produced state', async () => {
    const api = mockApi({ ...stubs(), 'PATCH /api/content/pieces/5/': makePiece() })
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Marcar como producida' }))
    await waitFor(() => expect(api.writes()).toEqual([{ method: 'PATCH', url: '/api/content/pieces/5/', body: { production_done: true } }]))
  })

  it('opens the metrics form of a publication', async () => {
    mockApi(stubs())
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Métricas' }))
    expect(await screen.findByRole('dialog', { name: /Métricas · Reel de n8n · Instagram · @demo_user/ })).toBeInTheDocument()
  })

  it('deletes the piece after confirming and goes back to the project', async () => {
    const api = mockApi({ ...stubs(), 'DELETE /api/content/pieces/5/': null })
    const user = userEvent.setup()
    const { router } = renderPage()
    await user.click(await screen.findByRole('button', { name: 'Eliminar pieza' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Eliminar' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/content/projects/1'))
    expect(api.writes()).toEqual([{ method: 'DELETE', url: '/api/content/pieces/5/', body: undefined }])
  })
})
