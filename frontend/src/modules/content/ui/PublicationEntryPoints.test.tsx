import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { paginated } from '../../../test/fixtures'
import { makeAccount, makeProject, makeTopic, mockApi, renderContent } from '../testing'
import { OverviewPage } from './OverviewPage'
import { ProjectDetailPage } from './ProjectDetailPage'
import { PieceDialog } from './forms/PieceDialog'
import { IdeaDialog } from './forms/IdeaDialog'

const empty = { week_start: '2026-11-02', week_end: '2026-11-08', to_produce: [], drafts: [], scheduled: [], published: [] }

const projectStubs = {
  'GET /api/content/projects/1/': makeProject(),
  'GET /api/content/projects/1/published/': [],
  'GET /api/content/topics/': paginated([makeTopic()]),
  'GET /api/content/accounts/': paginated([makeAccount()]),
  'GET /api/content/ideas/': paginated([]),
}

const renderProject = () => renderContent(<ProjectDetailPage />, { path: '/content/projects/:projectId', at: '/content/projects/1' })

describe('Publicaciones tab entry points', () => {
  it('shows both buttons as the call to action of the empty state', async () => {
    mockApi(projectStubs)
    renderProject()
    expect(await screen.findByText('Todavía no hay publicaciones registradas en este proyecto.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Registrar publicada' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Planificar' })).toBeInTheDocument()
  })

  it('opens the register flow for that project without asking for it', async () => {
    mockApi(projectStubs)
    const user = userEvent.setup()
    renderProject()
    await user.click(await screen.findByRole('button', { name: 'Registrar publicada' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Registrar publicada' }))
    expect(dialog.queryByLabelText('Proyecto')).not.toBeInTheDocument()
    expect(dialog.getByLabelText(/Título/)).toHaveFocus()
  })

  it('keeps the tab list from adding a vertical scrollbar', async () => {
    mockApi(projectStubs)
    renderProject()
    await screen.findByRole('tablist')
    expect(screen.getByRole('tablist').parentElement?.parentElement?.className).toContain('overflow-y-hidden')
  })
})

describe('Resumen entry points', () => {
  it('offers both flows, asks for the project, and no longer duplicates the Proyectos tab as a button', async () => {
    mockApi({ 'GET /api/content/roadmap/': empty, 'GET /api/content/projects/': paginated([makeProject()]) })
    const user = userEvent.setup()
    renderContent(<OverviewPage />, { path: '/content' })
    await screen.findByText('No hay borradores.')
    expect(screen.queryByRole('link', { name: 'Proyectos' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Planificar' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Planificar' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Planificar' }))
    expect(dialog.getByLabelText(/Proyecto/)).toBeInTheDocument()
  })
})

describe('Idioma', () => {
  it('is gone from the piece and idea forms', async () => {
    mockApi({ 'GET /api/content/topics/': paginated([]) })
    renderContent(<PieceDialog projectId={1} onClose={() => {}} />)
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    expect(screen.queryByLabelText('Idioma')).not.toBeInTheDocument()
  })

  it('is not sent when saving a piece', async () => {
    const api = mockApi({ 'GET /api/content/topics/': paginated([]), 'POST /api/content/pieces/': {} })
    const user = userEvent.setup()
    renderContent(<PieceDialog projectId={1} onClose={() => {}} />)
    await user.type(await screen.findByLabelText(/Título/), 'Pieza')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    await screen.findByRole('dialog')
    expect(api.writes()[0].body).not.toHaveProperty('language')
  })

  it('idea form has no language either', async () => {
    mockApi({ 'GET /api/content/topics/': paginated([]) })
    renderContent(<IdeaDialog projectId={1} onClose={() => {}} />)
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    expect(screen.queryByLabelText('Idioma')).not.toBeInTheDocument()
  })
})
