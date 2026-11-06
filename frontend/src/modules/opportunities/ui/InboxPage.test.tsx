import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../../shared/i18n'
import { Toaster } from '../../../shared/feedback/Toaster'
import { jsonResponse, paginated } from '../../../test/fixtures'
import { createTestQueryClient } from '../../../test/render'
import type { FetchRun, Opportunity, OpportunitySummary, SearchPreferences } from '../model/types'
import { InboxPage } from './InboxPage'

function opportunity(extra: Partial<Opportunity> = {}): Opportunity {
  return {
    id: 1,
    source: 'getonboard',
    external_id: 'senior-python',
    url: 'https://www.getonbrd.com/jobs/senior-python',
    title: 'Senior Python Developer',
    company_name: 'Acme',
    description: 'Línea 1\nLínea 2',
    salary_min: '3000.00',
    salary_max: '4000.00',
    salary_currency: 'USD',
    salary_period: 'monthly',
    work_mode: 'remote',
    location: 'Argentina',
    countries: ['argentina'],
    seniority: 'senior',
    tags: ['Python', 'Django'],
    published_at: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
    applications_count: 12,
    score: 82,
    reasons: [
      { code: 'keyword_in_title', params: { keywords: ['python'] } },
      { code: 'remote', params: {} },
    ],
    status: 'new',
    dismiss_reason: '',
    application: null,
    ai_score: null,
    ai_summary: '',
    ai_strengths: [],
    ai_gaps: [],
    ai_model: '',
    ai_cost_usd: null,
    ai_analyzed_at: null,
    fetched_at: '2026-11-05T12:00:00Z',
    ...extra,
  }
}

const RUN: FetchRun = {
  id: 1,
  source: 'getonboard',
  trigger: 'scheduled',
  started_at: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
  finished_at: new Date().toISOString(),
  ok: true,
  fetched_count: 30,
  new_count: 12,
  filtered_count: 2,
  high_score_count: 4,
  error_code: '',
  error: '',
  retry_at: null,
}

const summary = (extra: Partial<OpportunitySummary> = {}): OpportunitySummary => ({
  counts: { new: 1, saved: 0, dismissed: 0, applied: 0 },
  latest_run: RUN,
  score_thresholds: { high: 70, medium: 40 },
  ai: { model: 'claude-haiku-5-5', daily_cap_usd: 0.5, spent_today_usd: 0.01 },
  ...extra,
})

const PREFS: SearchPreferences = {
  keywords: [],
  work_modes: [],
  countries: [],
  min_salary_usd: null,
  seniorities: [],
  enabled: true,
  geography_options: ['latam', 'argentina'],
}

type Handler = (url: string, init: RequestInit) => Response | undefined

function setup({ handler, data = summary(), items = [opportunity()] }: { handler?: Handler; data?: OpportunitySummary; items?: Opportunity[] } = {}) {
  const fetch = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const custom = handler?.(url, init)
    if (custom) return custom
    if (url.startsWith('/api/opportunities/summary/')) return jsonResponse(data)
    if (url.startsWith('/api/opportunities/preferences/')) return jsonResponse(PREFS)
    if (url.startsWith('/api/opportunities/?')) return jsonResponse(paginated(items))
    return jsonResponse({})
  })
  vi.stubGlobal('fetch', fetch)
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <MemoryRouter initialEntries={['/opportunities']}>
        <InboxPage />
      </MemoryRouter>
      <Toaster />
    </QueryClientProvider>,
  )
  return { fetch, user: userEvent.setup() }
}

const calls = (fetch: ReturnType<typeof vi.fn>, method: string) =>
  fetch.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === method).map(([url, init]) => [String(url), (init as RequestInit).body])

beforeEach(() => i18n.changeLanguage('es'))
afterEach(() => {
  vi.unstubAllGlobals()
  return i18n.changeLanguage('en')
})

describe('InboxPage', () => {
  it('lists the new opportunities with what they offer and why they match', async () => {
    setup()
    const card = await screen.findByRole('article', { name: 'Senior Python Developer' })
    expect(within(card).getByText('Acme')).toBeInTheDocument()
    expect(within(card).getByText('USD 3.000 – 4.000 / mes')).toBeInTheDocument()
    expect(within(card).getByText('Remoto')).toBeInTheDocument()
    expect(within(card).getByText('Argentina')).toBeInTheDocument()
    expect(within(card).getByText('Senior')).toBeInTheDocument()
    expect(within(card).getByText('Publicado hace 3 horas')).toBeInTheDocument()
    expect(within(card).getByText('12 postulantes')).toBeInTheDocument()
    expect(within(card).getByText('Coincidencia 82/100')).toBeInTheDocument()
    expect(within(card).getByText('Título: python')).toBeInTheDocument()
    const link = within(card).getByRole('link', { name: /Ver aviso en Get on Board/ })
    expect(link).toHaveAttribute('href', 'https://www.getonbrd.com/jobs/senior-python')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link.getAttribute('rel')).toContain('noopener')
    expect(screen.getByText('Última búsqueda: hace 3 horas · 12 nuevas')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Nuevas (1)' })).toHaveAttribute('aria-selected', 'true')
  })

  it('colors the score with the thresholds the summary sends', async () => {
    setup({ data: summary({ score_thresholds: { high: 90, medium: 50 } }) })
    const card = await screen.findByRole('article', { name: 'Senior Python Developer' })
    await waitFor(() => expect(within(card).getByText('Coincidencia 82/100').parentElement).toHaveAttribute('data-level', 'medium'))
  })

  it('never links a posting URL that is not http(s)', async () => {
    setup({ items: [opportunity({ url: 'data:text/html,<script>alert(1)</script>' })] })
    const card = await screen.findByRole('article', { name: 'Senior Python Developer' })
    expect(within(card).queryByRole('link', { name: /Ver aviso en Get on Board/ })).not.toBeInTheDocument()
  })

  it('shows the first-run message and the preferences when nothing was found yet', async () => {
    setup({ data: summary({ counts: { new: 0, saved: 0, dismissed: 0, applied: 0 }, latest_run: null }), items: [] })
    expect(
      await screen.findByText('Todavía no hay oportunidades. Configurá tus preferencias y apretá Buscar ahora.'),
    ).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Preferencias de búsqueda' })).toBeInTheDocument()
  })

  it('applying creates the application and links to it', async () => {
    const { fetch, user } = setup({
      handler: (url, init) =>
        init.method === 'POST' && url === '/api/opportunities/1/apply/'
          ? jsonResponse(opportunity({ status: 'applied', application: 77 }), 201)
          : undefined,
    })
    const card = await screen.findByRole('article', { name: 'Senior Python Developer' })
    await user.click(within(card).getByRole('button', { name: 'Postular' }))
    const link = await screen.findByRole('link', { name: 'Abrir la postulación' })
    expect(link).toHaveAttribute('href', '/applications/77')
    expect(calls(fetch, 'POST')).toEqual([['/api/opportunities/1/apply/', '{}']])
    expect(await screen.findByText('Postulación creada como borrador.')).toBeInTheDocument()
  })

  it('applying a posting already tracked links the existing application', async () => {
    setup({
      handler: (url, init) =>
        init.method === 'POST' && url === '/api/opportunities/1/apply/'
          ? jsonResponse({ ...opportunity({ status: 'applied', application: 5 }), already_tracked: true }, 200)
          : undefined,
    })
    const card = await screen.findByRole('article', { name: 'Senior Python Developer' })
    await userEvent.setup().click(within(card).getByRole('button', { name: 'Postular' }))
    expect(await screen.findByText('Ya la tenías en tus postulaciones: quedó vinculada.')).toBeInTheDocument()
    expect(screen.getByText(/Ya tenías una postulación para «Senior Python Developer»/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Abrir la postulación' })).toHaveAttribute('href', '/applications/5')
    expect(screen.queryByText('Postulación creada como borrador.')).not.toBeInTheDocument()
  })

  it('an applied opportunity whose application was deleted can be restored or applied again', async () => {
    const { fetch, user } = setup({
      items: [opportunity({ status: 'applied', application: null })],
      handler: (_url, init) => (init.method === 'POST' ? jsonResponse(opportunity({ status: 'new' })) : undefined),
    })
    const card = await screen.findByRole('article', { name: 'Senior Python Developer' })
    expect(within(card).getByText('Su postulación se borró. Podés restaurarla a Nuevas o postular de nuevo.')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: 'Postular' })).toBeInTheDocument()
    expect(within(card).queryByRole('link', { name: 'Ver postulación' })).not.toBeInTheDocument()
    await user.click(within(card).getByRole('button', { name: 'Restaurar' }))
    await waitFor(() => expect(calls(fetch, 'POST')).toEqual([['/api/opportunities/1/restore/', '{}']]))
  })

  it('dismissing asks for an optional reason', async () => {
    const { fetch, user } = setup({
      handler: (_url, init) => (init.method === 'POST' ? jsonResponse(opportunity({ status: 'dismissed' })) : undefined),
    })
    const card = await screen.findByRole('article', { name: 'Senior Python Developer' })
    await user.click(within(card).getByRole('button', { name: 'Descartar' }))
    const dialog = await screen.findByRole('dialog', { name: 'Descartar oportunidad' })
    await user.type(within(dialog).getByLabelText('Motivo (opcional)'), 'Pide inglés C2')
    await user.click(within(dialog).getByRole('button', { name: 'Descartar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(calls(fetch, 'POST')).toEqual([['/api/opportunities/1/dismiss/', '{"reason":"Pide inglés C2"}']])
  })

  it('shows the Claude analysis with its cost', async () => {
    const analyzed = opportunity({
      ai_score: 75,
      ai_summary: 'Buen encaje backend.',
      ai_strengths: ['Python'],
      ai_gaps: ['Kubernetes'],
      ai_model: 'claude-haiku-5-5',
      ai_cost_usd: '0.000200',
      ai_analyzed_at: '2026-11-05T12:00:00Z',
    })
    const { user } = setup({
      handler: (url, init) => (init.method === 'POST' && url.endsWith('/analyze/') ? jsonResponse(analyzed) : undefined),
    })
    const card = await screen.findByRole('article', { name: 'Senior Python Developer' })
    expect(within(card).getByText(/Cada análisis usa claude-haiku-5-5/)).toBeInTheDocument()
    await user.click(within(card).getByRole('button', { name: 'Analizar con Claude' }))
    const panel = await within(card).findByRole('region', { name: 'Análisis con Claude' })
    expect(within(panel).getByText('Encaje según Claude: 75/100')).toBeInTheDocument()
    expect(within(panel).getByText('Kubernetes')).toBeInTheDocument()
    expect(within(panel).getByText(/Este análisis costó US\$\s?0,0002 \(claude-haiku-5-5\)/)).toBeInTheDocument()
  })

  it('explains when the daily analysis cap is reached', async () => {
    const { user } = setup({
      handler: (url, init) =>
        init.method === 'POST' && url.endsWith('/analyze/')
          ? jsonResponse({ code: 'daily_cap_reached', detail: 'cap', daily_cap_usd: 0.5, spent_today_usd: 0.51 }, 409)
          : undefined,
    })
    const card = await screen.findByRole('article', { name: 'Senior Python Developer' })
    await user.click(within(card).getByRole('button', { name: 'Analizar con Claude' }))
    expect(await within(card).findByRole('alert')).toHaveTextContent('Se alcanzó el tope diario de gasto en análisis')
  })

  it('explains when another analysis is running', async () => {
    const { user } = setup({
      handler: (url, init) =>
        init.method === 'POST' && url.endsWith('/analyze/') ? jsonResponse({ code: 'analysis_in_progress', detail: 'busy' }, 409) : undefined,
    })
    const card = await screen.findByRole('article', { name: 'Senior Python Developer' })
    await user.click(within(card).getByRole('button', { name: 'Analizar con Claude' }))
    expect(await within(card).findByRole('alert')).toHaveTextContent('Hay otro análisis en curso. Probá de nuevo en unos segundos.')
  })

  it('searches now and reports how many came in', async () => {
    const { fetch, user } = setup({
      handler: (url, init) => (init.method === 'POST' && url === '/api/opportunities/run/' ? jsonResponse({ ...RUN, new_count: 5 }) : undefined),
    })
    await user.click(await screen.findByRole('button', { name: 'Buscar ahora' }))
    expect(await screen.findByText('Búsqueda lista: 5 oportunidades nuevas.')).toBeInTheDocument()
    expect(calls(fetch, 'POST')).toEqual([['/api/opportunities/run/', '{}']])
  })

  it('saves the preferences', async () => {
    const { fetch, user } = setup({
      handler: (_url, init) => (init.method === 'PUT' ? jsonResponse({ ...PREFS, keywords: ['python', 'react'] }) : undefined),
    })
    await user.click(await screen.findByRole('button', { name: 'Preferencias' }))
    const keywords = await screen.findByLabelText('Palabras clave')
    await user.type(keywords, 'python, react{Enter}')
    expect(screen.getByRole('button', { name: 'Quitar react' })).toBeInTheDocument()
    await user.click(screen.getByLabelText('Remoto'))
    await user.click(screen.getByLabelText('Remoto LATAM (toda la región)'))
    await user.type(screen.getByLabelText('Salario mínimo (USD brutos por mes)'), '2500')
    await user.click(screen.getByRole('button', { name: 'Guardar preferencias' }))
    await waitFor(() => expect(calls(fetch, 'PUT')).toHaveLength(1))
    expect(JSON.parse(String(calls(fetch, 'PUT')[0][1]))).toEqual({
      keywords: ['python', 'react'],
      work_modes: ['remote'],
      countries: ['latam'],
      min_salary_usd: 2500,
      seniorities: [],
      enabled: true,
    })
  })
})
