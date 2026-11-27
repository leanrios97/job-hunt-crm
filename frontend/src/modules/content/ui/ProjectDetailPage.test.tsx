import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { paginated } from '../../../test/fixtures'
import { formatCount } from '../model/format'
import { makeAccount, makeIdea, makePiece, makeProject, makeSnapshot, makeTopic, mockApi, renderContent } from '../testing'
import { ProjectDetailPage } from './ProjectDetailPage'
import { chooseOption } from '../../../test/select'

const published = [
  {
    id: 9,
    piece: 5,
    piece_title: 'Reel de n8n',
    format: 'photo',
    account: 3,
    platform: 'instagram',
    handle: '@demo_user',
    caption: '',
    url: 'https://instagram.com/p/abc',
    published_at: '2026-11-03T15:00:00Z',
    latest_metrics: makeSnapshot({ views: 1500, date: '2026-11-05' }),
  },
  { id: 10, piece: 6, piece_title: 'Sin datos', format: 'reel', account: 3, platform: 'instagram', handle: '@demo_user', caption: '', url: '', published_at: '2026-11-04T15:00:00Z', latest_metrics: null },
]

const stubs = {
  'GET /api/content/projects/1/': makeProject(),
  'GET /api/content/projects/1/published/': published,
  'GET /api/content/pieces/': paginated([makePiece({ id: 5, title: 'Reel de n8n', format: 'photo', topic: 2, production_date: '2026-11-04', production_done: true })]),
  'GET /api/content/topics/': paginated([makeTopic({ id: 2, name: 'n8n' })]),
  'GET /api/content/accounts/': paginated([makeAccount({ id: 3, handle: '@demo_user', url: 'https://instagram.com/demo_user' })]),
  'GET /api/content/ideas/': paginated([makeIdea()]),
  'GET /api/content/projects/1/topics/summary/': [],
}

const renderPage = (tab?: string) =>
  renderContent(<ProjectDetailPage />, { path: '/content/projects/:projectId', at: `/content/projects/1${tab ? `?tab=${tab}` : ''}`, routes: [{ path: '/content/projects', element: <p>Lista</p> }] })

describe('ProjectDetailPage', () => {
  it('opens on the published history with the latest metrics of each publication', async () => {
    mockApi(stubs)
    renderPage()
    expect(await screen.findByRole('heading', { name: 'Automatizaciones' })).toBeInTheDocument()
    const row = within((await screen.findByRole('link', { name: 'Reel de n8n' })).closest('tr') as HTMLElement)
    expect(row.getByText('Instagram · @demo_user')).toBeInTheDocument()
    expect(row.getByText('Foto')).toBeInTheDocument()
    expect(row.getByText('03/11/2026')).toBeInTheDocument()
    expect(row.getByText(formatCount(1500))).toBeInTheDocument()
    expect(row.getByText('05/11/2026')).toBeInTheDocument()
    const none = within(screen.getByRole('link', { name: 'Sin datos' }).closest('tr') as HTMLElement)
    expect(none.getByText('Sin métricas')).toBeInTheDocument()
  })

  it('leaves out the metric columns while no publication has metrics', async () => {
    mockApi({ ...stubs, 'GET /api/content/projects/1/published/': published.map((p) => ({ ...p, latest_metrics: null })) })
    renderPage()
    await screen.findByRole('link', { name: 'Reel de n8n' })
    const headers = within(screen.getByRole('table')).getAllByRole('columnheader').map((h) => h.textContent)
    expect(headers).not.toContain('Vistas')
    expect(headers).toContain('Métricas al')
  })

  it('has the five areas as tabs, in the URL', async () => {
    mockApi(stubs)
    const user = userEvent.setup()
    const { router } = renderPage()
    await screen.findByRole('heading', { name: 'Automatizaciones' })
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Publicaciones', 'Piezas', 'Ideas', 'Temas', 'Cuentas'])
    await user.click(screen.getByRole('tab', { name: 'Cuentas' }))
    expect(router.state.location.search).toBe('?tab=accounts')
    expect(await screen.findByRole('link', { name: 'https://instagram.com/demo_user' })).toBeInTheDocument()
  })

  it('lists the pieces with their topic and produced state', async () => {
    mockApi(stubs)
    renderPage('pieces')
    const row = within((await screen.findByRole('link', { name: 'Reel de n8n' })).closest('tr') as HTMLElement)
    expect(await row.findByText('n8n')).toBeInTheDocument()
    expect(row.getByText('Foto')).toBeInTheDocument()
    expect(row.getByText('04/11/2026')).toBeInTheDocument()
    expect(row.getByRole('checkbox', { name: 'Producida: Reel de n8n' })).toBeChecked()
  })

  it('creates an account for the project', async () => {
    const api = mockApi({ ...stubs, 'POST /api/content/accounts/': makeAccount() })
    const user = userEvent.setup()
    renderPage('accounts')
    await user.click(await screen.findByRole('button', { name: 'Nueva cuenta' }))
    const dialog = within(screen.getByRole('dialog'))
    await chooseOption(user, dialog.getByLabelText('Plataforma'), 'TikTok')
    await user.type(dialog.getByLabelText('Usuario o identificador'), '@leo.tk')
    await user.click(dialog.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(api.writes()).toEqual([{ method: 'POST', url: '/api/content/accounts/', body: { project: 1, platform: 'tiktok', handle: '@leo.tk', url: '' } }]))
  })

  it('exports the CSV of this project', async () => {
    mockApi(stubs)
    renderPage()
    expect(await screen.findByRole('link', { name: 'Exportar CSV' })).toHaveAttribute('href', '/api/content/projects/1/export.csv')
  })

  it('goes back to the list after deleting the project', async () => {
    const api = mockApi({ ...stubs, 'DELETE /api/content/projects/1/': null })
    const user = userEvent.setup()
    const { router } = renderPage()
    await user.click(await screen.findByRole('button', { name: 'Eliminar' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Eliminar' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/content/projects'))
    expect(api.writes()).toEqual([{ method: 'DELETE', url: '/api/content/projects/1/', body: undefined }])
  })

  it('shows an error when the project does not exist', async () => {
    mockApi({})
    renderPage()
    expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
  })
})
