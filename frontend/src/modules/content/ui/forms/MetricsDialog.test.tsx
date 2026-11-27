import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { paginated } from '../../../../test/fixtures'
import { makeSnapshot, mockApi, renderContent } from '../../testing'
import { MetricsDialog } from './MetricsDialog'

const variantId = 1
const renderDialog = () => renderContent(<MetricsDialog variantId={variantId} label="Reel de n8n · @demo_user" onClose={vi.fn()} />)
const setDate = (value: string) => fireEvent.change(screen.getByLabelText('Fecha'), { target: { value } })

describe('MetricsDialog', () => {
  it('shows the latest snapshot and the history', async () => {
    mockApi({
      'GET /api/content/metrics/': paginated([makeSnapshot({ id: 2, date: '2026-11-05', views: 400 }), makeSnapshot({ id: 1, date: '2026-11-03', views: 100 })]),
    })
    renderDialog()
    expect(await screen.findByText(/Última carga: 05\/11\/2026/)).toBeInTheDocument()
    const history = within(screen.getByRole('table'))
    expect(history.getByText('03/11/2026')).toBeInTheDocument()
    expect(history.getByText('05/11/2026')).toBeInTheDocument()
  })

  it('registers a daily snapshot, blank counters meaning zero', async () => {
    const api = mockApi({ 'GET /api/content/metrics/': paginated([]), 'POST /api/content/metrics/': makeSnapshot() })
    const user = userEvent.setup()
    renderDialog()
    await screen.findByText('Todavía no hay métricas cargadas.')
    setDate('2026-11-06')
    await user.type(screen.getByLabelText('Vistas'), '250')
    await user.type(screen.getByLabelText('Me gusta'), '12')
    await user.click(screen.getByRole('button', { name: 'Guardar métricas' }))

    await waitFor(() =>
      expect(api.writes()).toEqual([
        { method: 'POST', url: '/api/content/metrics/', body: { variant: 1, date: '2026-11-06', views: 250, likes: 12, comments: 0, saves: 0, shares: 0, clicks: 0 } },
      ]),
    )
  })

  it('updates the snapshot of the same day instead of creating a duplicate', async () => {
    const api = mockApi({ 'GET /api/content/metrics/': paginated([makeSnapshot({ id: 8, date: '2026-11-03' })]), 'PATCH /api/content/metrics/8/': makeSnapshot() })
    const user = userEvent.setup()
    renderDialog()
    await screen.findByText(/Última carga/)
    setDate('2026-11-03')
    await user.clear(screen.getByLabelText('Vistas'))
    await user.type(screen.getByLabelText('Vistas'), '999')
    await user.click(screen.getByRole('button', { name: 'Guardar métricas' }))

    await waitFor(() => expect(api.writes()).toHaveLength(1))
    expect(api.writes()[0]).toMatchObject({ method: 'PATCH', url: '/api/content/metrics/8/', body: { variant: 1, date: '2026-11-03', views: 999 } })
  })

  it('loads a past snapshot into the form to edit it', async () => {
    mockApi({ 'GET /api/content/metrics/': paginated([makeSnapshot({ id: 8, date: '2026-11-03', views: 321 })]) })
    const user = userEvent.setup()
    renderDialog()
    await screen.findByText(/Última carga/)
    await user.click(screen.getByRole('button', { name: 'Editar 03/11/2026' }))
    expect(screen.getByLabelText('Fecha')).toHaveValue('2026-11-03')
    expect(screen.getByLabelText('Vistas')).toHaveValue('321')
  })

  it('rejects negative and decimal counters without calling the API', async () => {
    const api = mockApi({ 'GET /api/content/metrics/': paginated([]) })
    const user = userEvent.setup()
    renderDialog()
    await screen.findByText('Todavía no hay métricas cargadas.')
    setDate('2026-11-06')
    await user.type(screen.getByLabelText('Vistas'), '-3')
    await user.type(screen.getByLabelText('Guardados'), '1.5')
    await user.click(screen.getByRole('button', { name: 'Guardar métricas' }))

    expect(await screen.findAllByText('Ingrese un número entero mayor o igual a 0.')).toHaveLength(2)
    expect(api.writes()).toEqual([])
  })
})
