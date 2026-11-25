import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { paginated } from '../../../test/fixtures'
import { makeProject, mockApi, renderContent } from '../testing'
import { ProjectsPage } from './ProjectsPage'

const json = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('ProjectsPage', () => {
  it('lists the projects linking to their detail', async () => {
    mockApi({ 'GET /api/content/projects/': paginated([makeProject({ id: 4, name: 'Automatizaciones' })]) })
    renderContent(<ProjectsPage />)
    expect(await screen.findByRole('link', { name: 'Automatizaciones' })).toHaveAttribute('href', '/content/projects/4')
    expect(screen.getByText('Nicho de automatización')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Exportar CSV' })).toHaveAttribute('href', '/api/content/export.csv')
  })

  it('shows the empty state', async () => {
    mockApi({ 'GET /api/content/projects/': paginated([]) })
    renderContent(<ProjectsPage />)
    expect(await screen.findByText('Todavía no hay proyectos. Cree el primero para empezar.')).toBeInTheDocument()
  })

  it('shows a load error', async () => {
    mockApi({ 'GET /api/content/projects/': () => new Response('boom', { status: 500 }) })
    renderContent(<ProjectsPage />)
    expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
  })

  it('creates a project', async () => {
    const api = mockApi({ 'GET /api/content/projects/': paginated([]), 'POST /api/content/projects/': makeProject() })
    const user = userEvent.setup()
    renderContent(<ProjectsPage />)
    await user.click(await screen.findByRole('button', { name: 'Nuevo proyecto' }))
    const dialog = within(screen.getByRole('dialog'))
    await user.type(dialog.getByLabelText('Nombre'), 'Finanzas')
    await user.type(dialog.getByLabelText('Descripción'), 'Nicho de finanzas')
    await user.click(dialog.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(api.writes()).toEqual([{ method: 'POST', url: '/api/content/projects/', body: { name: 'Finanzas', description: 'Nicho de finanzas' } }]))
    expect(await screen.findByText('Proyecto guardado.')).toBeInTheDocument()
  })

  it('shows a duplicate name error in Spanish', async () => {
    mockApi({
      'GET /api/content/projects/': paginated([]),
      'POST /api/content/projects/': () => json({ name: ['content project with this name already exists.'] }, 400),
    })
    const user = userEvent.setup()
    renderContent(<ProjectsPage />)
    await user.click(await screen.findByRole('button', { name: 'Nuevo proyecto' }))
    await user.type(screen.getByLabelText('Nombre'), 'Finanzas')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText('Ya existe un proyecto con ese nombre.')).toBeInTheDocument()
  })

  it('edits a project', async () => {
    const api = mockApi({ 'GET /api/content/projects/': paginated([makeProject({ id: 4 })]), 'PATCH /api/content/projects/4/': makeProject() })
    const user = userEvent.setup()
    renderContent(<ProjectsPage />)
    await user.click(await screen.findByRole('button', { name: 'Editar' }))
    const name = screen.getByLabelText('Nombre')
    await user.clear(name)
    await user.type(name, 'Renombrado')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(api.writes()).toEqual([{ method: 'PATCH', url: '/api/content/projects/4/', body: { name: 'Renombrado', description: 'Nicho de automatización' } }]))
  })

  it('deletes a project only after confirming', async () => {
    const api = mockApi({ 'GET /api/content/projects/': paginated([makeProject({ id: 4 })]), 'DELETE /api/content/projects/4/': null })
    const user = userEvent.setup()
    renderContent(<ProjectsPage />)
    await user.click(await screen.findByRole('button', { name: 'Eliminar' }))
    const dialog = within(screen.getByRole('alertdialog'))
    expect(dialog.getByText(/También se eliminarán sus cuentas, temas, ideas, piezas y publicaciones/)).toBeInTheDocument()
    expect(api.writes()).toEqual([])
    await user.click(dialog.getByRole('button', { name: 'Eliminar' }))
    await waitFor(() => expect(api.writes()).toEqual([{ method: 'DELETE', url: '/api/content/projects/4/', body: undefined }]))
  })
})
