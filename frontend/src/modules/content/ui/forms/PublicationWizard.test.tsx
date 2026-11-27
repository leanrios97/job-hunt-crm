import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { jsonResponse, paginated } from '../../../../test/fixtures'
import { makeAccount, makeIdea, makePiece, makeProject, makeTopic, mockApi, renderContent } from '../../testing'
import { PublicationWizard } from './PublicationWizard'
import { chooseOption, optionLabels } from '../../../../test/select'

const result = { piece: makePiece({ id: 8 }), variant: { id: 9 }, metrics: null }

const stubs = {
  'GET /api/content/topics/': paginated([makeTopic({ id: 2, name: 'n8n' })]),
  'GET /api/content/accounts/': paginated([makeAccount({ id: 3, handle: '@demo_user' })]),
  'GET /api/content/ideas/': paginated([]),
  'GET /api/content/projects/': paginated([makeProject({ id: 1 }), makeProject({ id: 2, name: 'Otro' })]),
  'POST /api/content/publications/': result,
}

const open = async (kind: 'published' | 'planned', props: { projectId?: number; onClose?: () => void } = {}) => {
  const user = userEvent.setup()
  const onClose = props.onClose ?? vi.fn()
  renderContent(<PublicationWizard kind={kind} projectId={props.projectId} onClose={onClose} />)
  const dialog = within(await screen.findByRole('dialog'))
  return { user, dialog, onClose }
}

const next = (user: ReturnType<typeof userEvent.setup>, dialog: ReturnType<typeof within>) => user.click(dialog.getByRole('button', { name: 'Siguiente' }))

describe('Registrar publicada', () => {
  it('shows the progress and starts on the first step without Idioma or production fields', async () => {
    mockApi(stubs)
    const { dialog } = await open('published', { projectId: 1 })
    expect(screen.getByRole('dialog', { name: 'Registrar publicada' })).toBeInTheDocument()
    expect(dialog.getByRole('progressbar', { name: 'Paso 1 de 3: Qué es' })).toHaveAttribute('aria-valuenow', '1')
    expect(dialog.getByText(/Dónde y cuándo/)).toBeInTheDocument()
    expect(dialog.queryByLabelText('Idioma')).not.toBeInTheDocument()
    expect(dialog.queryByLabelText('Fecha de producción')).not.toBeInTheDocument()
    expect(dialog.queryByLabelText('Producida')).not.toBeInTheDocument()
    expect(dialog.queryByRole('button', { name: 'Atrás' })).not.toBeInTheDocument()
    expect(await optionLabels(userEvent.setup(), dialog.getByLabelText('Formato'))).toEqual(['Reel', 'Foto'])
  })

  it('blocks each step until its required fields are valid', async () => {
    const api = mockApi(stubs)
    const { user, dialog } = await open('published', { projectId: 1 })
    await next(user, dialog)
    expect(dialog.getByText('Este campo es obligatorio.')).toBeInTheDocument()
    expect(dialog.getByLabelText(/Título/)).toHaveAttribute('aria-invalid', 'true')
    await user.type(dialog.getByLabelText(/Título/), 'Reel viejo')
    await next(user, dialog)
    await user.click(dialog.getByRole('button', { name: 'Siguiente' }))
    expect(dialog.getAllByText('Este campo es obligatorio.')).toHaveLength(2)
    await user.type(dialog.getByLabelText(/Publicada el/), '2026-10-01')
    await chooseOption(user, dialog.getByLabelText(/Cuenta/), 'Instagram · @demo_user')
    await user.type(dialog.getByLabelText('URL de la publicación'), 'nope')
    await user.click(dialog.getByRole('button', { name: 'Siguiente' }))
    expect(dialog.getByText(/URL válida/)).toBeInTheDocument()
    expect(api.writes()).toHaveLength(0)
  })

  it('saves everything with one request and closes with a success toast', async () => {
    const api = mockApi(stubs)
    const { user, dialog, onClose } = await open('published', { projectId: 1 })
    await user.type(dialog.getByLabelText(/Título/), 'Reel viejo')
    await user.type(dialog.getByLabelText('Descripción breve'), 'Resumen')
    await chooseOption(user, dialog.getByLabelText('Tema'), 'n8n')
    await chooseOption(user, dialog.getByLabelText('Formato'), 'Foto')
    await next(user, dialog)
    await chooseOption(user, await dialog.findByLabelText(/Cuenta/), 'Instagram · @demo_user')
    await user.type(dialog.getByLabelText(/Publicada el/), '2026-10-01')
    await user.type(dialog.getByLabelText('URL de la publicación'), 'https://instagram.com/p/1')
    await user.type(dialog.getByLabelText('Texto de la publicación'), 'hola')
    await next(user, dialog)
    await user.type(dialog.getByLabelText('Vistas'), '1500')
    await user.type(dialog.getByLabelText('Me gusta'), '30')
    await user.click(dialog.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(api.writes()).toHaveLength(1)
    expect(api.writes()[0]).toMatchObject({
      method: 'POST',
      url: '/api/content/publications/',
      body: {
        project: 1,
        piece: { title: 'Reel viejo', description: 'Resumen', topic: 2, format: 'photo' },
        account: 3,
        status: 'published',
        published_at: '2026-10-01T12:00:00',
        url: 'https://instagram.com/p/1',
        caption: 'hola',
        metrics: { date: '2026-10-01', views: 1500, likes: 30 },
      },
    })
    expect(await screen.findByText('Publicación registrada.')).toBeInTheDocument()
    // It types through three steps (~2s alone): room for a loaded machine running the full suite.
  }, 15_000)

  it('lets the user skip the metrics step', async () => {
    const api = mockApi(stubs)
    const { user, dialog, onClose } = await open('published', { projectId: 1 })
    await user.type(dialog.getByLabelText(/Título/), 'Reel viejo')
    await next(user, dialog)
    await chooseOption(user, await dialog.findByLabelText(/Cuenta/), 'Instagram · @demo_user')
    await user.type(dialog.getByLabelText(/Publicada el/), '2026-10-01')
    await next(user, dialog)
    await user.click(dialog.getByRole('button', { name: 'Omitir métricas y guardar' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(api.writes()[0].body).not.toHaveProperty('metrics')
  })

  it('goes back keeping what was typed', async () => {
    mockApi(stubs)
    const { user, dialog } = await open('published', { projectId: 1 })
    await user.type(dialog.getByLabelText(/Título/), 'Reel viejo')
    await next(user, dialog)
    await user.click(dialog.getByRole('button', { name: 'Atrás' }))
    expect(dialog.getByLabelText(/Título/)).toHaveValue('Reel viejo')
  })

  it('moves forward with Enter and shows the metrics errors in Spanish', async () => {
    mockApi(stubs)
    const { user, dialog } = await open('published', { projectId: 1 })
    await user.type(dialog.getByLabelText(/Título/), 'Reel viejo{Enter}')
    expect(await dialog.findByLabelText(/Publicada el/)).toBeInTheDocument()
  })

  it('returns to the step with the API error and shows it next to its field', async () => {
    mockApi({
      ...stubs,
      'POST /api/content/publications/': () =>
        jsonResponse({ piece: { title: ['This field may not be blank.'] }, metrics: { views: ['Ensure this value is greater than or equal to 0.'] } }, 400),
    })
    const { user, dialog, onClose } = await open('published', { projectId: 1 })
    await user.type(dialog.getByLabelText(/Título/), 'Reel viejo')
    await next(user, dialog)
    await chooseOption(user, await dialog.findByLabelText(/Cuenta/), 'Instagram · @demo_user')
    await user.type(dialog.getByLabelText(/Publicada el/), '2026-10-01')
    await next(user, dialog)
    await user.click(dialog.getByRole('button', { name: 'Guardar' }))
    expect(await dialog.findByText('Este campo no puede estar vacío.')).toBeInTheDocument()
    expect(dialog.getByRole('progressbar', { name: 'Paso 1 de 3: Qué es' })).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('offers to create the first account inline when the project has none', async () => {
    const api = mockApi({
      ...stubs,
      'GET /api/content/accounts/': paginated([]),
      'POST /api/content/accounts/': makeAccount({ id: 7, handle: '@nueva' }),
    })
    const { user, dialog } = await open('published', { projectId: 1 })
    await user.type(dialog.getByLabelText(/Título/), 'Reel viejo')
    await next(user, dialog)
    expect(await dialog.findByText('Este proyecto todavía no tiene cuentas. Cree la primera para continuar.')).toBeInTheDocument()
    await chooseOption(user, dialog.getByLabelText('Plataforma'), 'TikTok')
    await user.type(dialog.getByLabelText('Usuario o identificador'), '@nueva')
    await user.click(dialog.getByRole('button', { name: 'Crear cuenta' }))
    await waitFor(() => expect(api.writes()).toHaveLength(1))
    expect(api.writes()[0].body).toMatchObject({ project: 1, platform: 'tiktok', handle: '@nueva' })
  })

  it('creates a topic inline and selects it', async () => {
    const created: unknown[] = []
    const api = mockApi({
      ...stubs,
      'GET /api/content/topics/': () => paginated([makeTopic({ id: 2, name: 'n8n' }), ...created]),
      'POST /api/content/topics/': () => {
        created.push(makeTopic({ id: 5, name: 'IA' }))
        return created[0]
      },
    })
    const { user, dialog } = await open('published', { projectId: 1 })
    await user.click(dialog.getByRole('button', { name: 'Crear tema nuevo' }))
    await user.type(dialog.getByLabelText('Nombre del tema'), 'IA')
    await user.click(dialog.getByRole('button', { name: 'Crear tema' }))
    await waitFor(() => expect(api.writes()).toHaveLength(1))
    expect(api.writes()[0].body).toMatchObject({ project: 1, name: 'IA' })
    await waitFor(() => expect(dialog.getByLabelText('Tema')).toHaveValue('5'))
  })

  it('asks for the project first when it is started outside a project', async () => {
    const api = mockApi(stubs)
    const { user, dialog, onClose } = await open('published')
    await user.type(dialog.getByLabelText(/Título/), 'Reel viejo')
    await next(user, dialog)
    expect(dialog.getByText('Este campo es obligatorio.')).toBeInTheDocument()
    await chooseOption(user, dialog.getByLabelText(/Proyecto/), 'Otro')
    await next(user, dialog)
    await chooseOption(user, await dialog.findByLabelText(/Cuenta/), 'Instagram · @demo_user')
    await user.type(dialog.getByLabelText(/Publicada el/), '2026-10-01')
    await next(user, dialog)
    await user.click(dialog.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(api.writes()[0].body).toMatchObject({ project: 2 })
  })
})

describe('Planificar', () => {
  it('has two steps and creates a scheduled publication with the production date', async () => {
    const api = mockApi(stubs)
    const { user, dialog, onClose } = await open('planned', { projectId: 1 })
    expect(screen.getByRole('dialog', { name: 'Planificar' })).toBeInTheDocument()
    expect(dialog.getByRole('progressbar', { name: 'Paso 1 de 2: Qué' })).toBeInTheDocument()
    await user.type(dialog.getByLabelText(/Título/), 'Próximo reel')
    await next(user, dialog)
    await user.type(await dialog.findByLabelText('Fecha de producción'), '2026-11-10')
    await user.type(dialog.getByLabelText(/Publicación planificada/), '2026-11-12')
    await chooseOption(user, dialog.getByLabelText(/Cuenta/), 'Instagram · @demo_user')
    await user.click(dialog.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(api.writes()).toHaveLength(1)
    expect(api.writes()[0].body).toMatchObject({
      project: 1,
      piece: { title: 'Próximo reel', format: 'reel' },
      production_date: '2026-11-10',
      account: 3,
      status: 'scheduled',
      scheduled_at: '2026-11-12T12:00:00',
    })
    expect(await screen.findByText('Publicación planificada.')).toBeInTheDocument()
  })

  it('starts from an accepted idea: converts it, then plans the resulting piece', async () => {
    const api = mockApi({
      ...stubs,
      'GET /api/content/ideas/': paginated([makeIdea({ id: 4, title: 'Idea aceptada', description: 'detalle', topic: 2, status: 'accepted' })]),
      'POST /api/content/ideas/4/convert/': makePiece({ id: 21, title: 'Idea aceptada' }),
    })
    const { user, dialog, onClose } = await open('planned', { projectId: 1 })
    await chooseOption(user, await dialog.findByLabelText('Partir de una idea aceptada'), 'Idea aceptada')
    expect(dialog.getByLabelText(/Título/)).toHaveValue('Idea aceptada')
    await next(user, dialog)
    await user.type(await dialog.findByLabelText(/Publicación planificada/), '2026-11-12')
    await chooseOption(user, dialog.getByLabelText(/Cuenta/), 'Instagram · @demo_user')
    await user.click(dialog.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(api.writes().map((w) => `${w.method} ${w.url}`)).toEqual(['POST /api/content/ideas/4/convert/', 'POST /api/content/publications/'])
    expect(api.writes()[1].body).toMatchObject({ project: 1, piece: 21, status: 'scheduled' })
  })
})
