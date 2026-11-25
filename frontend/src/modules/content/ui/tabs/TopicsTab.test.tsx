import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { paginated } from '../../../../test/fixtures'
import { formatCount } from '../../model/format'
import { makeTopic, mockApi, renderContent } from '../../testing'
import { TopicsTab } from './TopicsTab'

const zero = { views: 0, likes: 0, comments: 0, saves: 0, shares: 0, clicks: 0 }
const noFormats = {
  reel: { published_variants: 0, average_views_per_published_variant: null },
  photo: { published_variants: 0, average_views_per_published_variant: null },
}
const summary = [
  {
    topic: 1,
    name: 'n8n',
    pieces_count: 3,
    published_variants_count: 2,
    last_published_at: '2026-11-03T15:00:00Z',
    metrics: { views: 1500, likes: 90, comments: 12, saves: 30, shares: 8, clicks: 5 },
    average_views_per_published_variant: 750,
    by_format: {
      reel: { published_variants: 1, average_views_per_published_variant: 1200 },
      photo: { published_variants: 1, average_views_per_published_variant: 300 },
    },
  },
  { topic: null, name: null, pieces_count: 1, published_variants_count: 0, last_published_at: null, metrics: zero, average_views_per_published_variant: null, by_format: noFormats },
]
const api = () =>
  mockApi({
    'GET /api/content/projects/1/topics/summary/': summary,
    'GET /api/content/topics/': paginated([makeTopic({ id: 1, name: 'n8n' })]),
  })

describe('TopicsTab', () => {
  it('shows what each topic covered and how it performed', async () => {
    api()
    renderContent(<TopicsTab projectId={1} />)
    const cell = await screen.findByRole('cell', { name: 'n8n' })
    const row = within(cell.closest('tr') as HTMLElement)
    const cells = row.getAllByRole('cell').map((c) => c.textContent)
    expect(cells.slice(0, 11)).toEqual(['n8n', '3', '2', '03/11/2026', formatCount(1500), '90', '12', '30', '8', '5', formatCount(750)])
    expect(cells[12]).toBe('EditarEliminar')
  })

  it('shows published count and average views per format in one compact cell', async () => {
    api()
    renderContent(<TopicsTab projectId={1} />)
    const cell = await screen.findByRole('cell', { name: 'n8n' })
    const formats = within(cell.closest('tr') as HTMLElement).getAllByRole('cell')[11]
    expect(formats).toHaveTextContent(`Reel: 1 · ${formatCount(1200)}`)
    expect(formats).toHaveTextContent(`Foto: 1 · ${formatCount(300)}`)
    expect(screen.getByRole('columnheader', { name: 'Por formato' })).toBeInTheDocument()
  })

  it('shows a dash instead of an average when a format has no publications', async () => {
    api()
    renderContent(<TopicsTab projectId={1} />)
    const cell = await screen.findByRole('cell', { name: 'Sin tema' })
    const formats = within(cell.closest('tr') as HTMLElement).getAllByRole('cell')[11]
    expect(formats).toHaveTextContent('Reel: 0 · —')
    expect(formats).toHaveTextContent('Foto: 0 · —')
  })

  it('shows pieces without a topic as a separate row, without invented numbers', async () => {
    api()
    renderContent(<TopicsTab projectId={1} />)
    const cell = await screen.findByRole('cell', { name: 'Sin tema' })
    const cells = within(cell.closest('tr') as HTMLElement).getAllByRole('cell')
    expect(cells[3]).toHaveTextContent('—')
    expect(cells[10]).toHaveTextContent('—')
    expect(within(cells[12]).queryByRole('button')).not.toBeInTheDocument()
  })

  it('creates a topic', async () => {
    const mock = mockApi({
      'GET /api/content/projects/1/topics/summary/': [],
      'GET /api/content/topics/': paginated([]),
      'POST /api/content/topics/': makeTopic(),
    })
    const user = userEvent.setup()
    renderContent(<TopicsTab projectId={1} />)
    await user.click(await screen.findByRole('button', { name: 'Nuevo tema' }))
    const dialog = within(screen.getByRole('dialog'))
    await user.type(dialog.getByLabelText('Nombre'), 'Make')
    await user.click(dialog.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(mock.writes()).toEqual([{ method: 'POST', url: '/api/content/topics/', body: { project: 1, name: 'Make', description: '' } }]))
  })

  it('deletes a topic after confirming', async () => {
    const mock = mockApi({
      'GET /api/content/projects/1/topics/summary/': summary,
      'GET /api/content/topics/': paginated([makeTopic({ id: 1, name: 'n8n' })]),
      'DELETE /api/content/topics/1/': null,
    })
    const user = userEvent.setup()
    renderContent(<TopicsTab projectId={1} />)
    const cell = await screen.findByRole('cell', { name: 'n8n' })
    await user.click(within(cell.closest('tr') as HTMLElement).getByRole('button', { name: 'Eliminar' }))
    const dialog = within(screen.getByRole('alertdialog'))
    expect(mock.writes()).toEqual([])
    await user.click(dialog.getByRole('button', { name: 'Eliminar' }))
    await waitFor(() => expect(mock.writes()).toEqual([{ method: 'DELETE', url: '/api/content/topics/1/', body: undefined }]))
  })

  it('shows the empty state when there are no topics', async () => {
    mockApi({ 'GET /api/content/projects/1/topics/summary/': [], 'GET /api/content/topics/': paginated([]) })
    renderContent(<TopicsTab projectId={1} />)
    expect(await screen.findByText('Todavía no hay temas en este proyecto.')).toBeInTheDocument()
  })
})
