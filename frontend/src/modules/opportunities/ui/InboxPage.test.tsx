import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../../shared/i18n'
import { Toaster } from '../../../shared/feedback/Toaster'
import { jsonResponse, paginated } from '../../../test/fixtures'
import { makeEffective, makePreferences } from '../../../test/opportunityFixtures'
import { createTestQueryClient } from '../../../test/render'
import type { FetchRun, Opportunity, OpportunitySummary, SearchPreferences, SourceOutcome } from '../model/types'
import { InboxPage } from './InboxPage'
import { chooseOption, hasOption } from '../../../test/select'

function opportunity(extra: Partial<Opportunity> = {}): Opportunity {
  return {
    id: 1,
    source: 'getonboard',
    kind: 'job',
    author_name: '',
    author_headline: '',
    author_url: '',
    contact_channel: 'unknown',
    contact_value: '',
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
    dismiss_category: '',
    dismissed_at: null,
    application: null,
    ai_score: null,
    ai_summary: '',
    ai_strengths: [],
    ai_gaps: [],
    ai_model: '',
    ai_cost_usd: null,
    ai_analyzed_at: null,
    english_level: '',
    rule_evidence: '',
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
  by_kind: { job: { new: 1, saved: 0, dismissed: 0, applied: 0 }, post: { new: 0, saved: 0, dismissed: 0, applied: 0 } },
  by_source: { getonboard: 1, linkedin: 0, linkedin_post: 0 },
  latest_run: RUN,
  latest_linkedin_run: null,
  latest_linkedin_post_run: null,
  posts_pending_analysis: 0,
  score_thresholds: { high: 70, medium: 40 },
  ai: { model: 'claude-haiku-5-5', daily_cap_usd: 0.5, spent_today_usd: 0.01 },
  ...extra,
})

const PREFS: SearchPreferences = makePreferences({
  keywords: [],
  post_queries: [],
  max_english_level: 'any',
  jobs_limit_per_keyword: null,
  geography_options: ['latam', 'argentina'],
})

type Handler = (url: string, init: RequestInit) => Response | Promise<Response> | undefined

function LocationProbe() {
  return <output data-testid="location">{useLocation().search}</output>
}

function setup({
  handler,
  data = summary(),
  items = [opportunity()],
  path = '/opportunities',
}: { handler?: Handler; data?: OpportunitySummary; items?: Opportunity[]; path?: string } = {}) {
  const fetch = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const custom = handler?.(url, init)
    if (custom) return custom
    if (url.startsWith('/api/opportunities/summary/')) return jsonResponse(data)
    if (url === '/api/opportunities/preferences/effective/') return jsonResponse(makeEffective())
    if (url.startsWith('/api/opportunities/preferences/')) return jsonResponse(PREFS)
    if (url.startsWith('/api/opportunities/?')) return jsonResponse(paginated(items))
    return jsonResponse({})
  })
  vi.stubGlobal('fetch', fetch)
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <InboxPage />
        <LocationProbe />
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

  it('names LinkedIn in the posting link of a LinkedIn opportunity', async () => {
    setup({ items: [opportunity({ source: 'linkedin', url: 'https://www.linkedin.com/jobs/view/42' })] })
    const card = await screen.findByRole('article', { name: 'Senior Python Developer' })
    const link = within(card).getByRole('link', { name: /Ver aviso en LinkedIn/ })
    expect(link).toHaveAttribute('href', 'https://www.linkedin.com/jobs/view/42')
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

  it('shows no LinkedIn line while LinkedIn has never run', async () => {
    setup()
    await screen.findByText('Última búsqueda: hace 3 horas · 12 nuevas')
    expect(screen.queryByText(/LinkedIn/)).not.toBeInTheDocument()
  })

  it('shows a compact LinkedIn status line when a LinkedIn run exists', async () => {
    setup({ data: summary({ latest_linkedin_run: { ...RUN, id: 2, source: 'linkedin', new_count: 5 } }) })
    expect(await screen.findByText('LinkedIn: hace 3 horas · 5 nuevas')).toBeInTheDocument()
  })

  it('maps a LinkedIn failure to a short text, never the raw backend error', async () => {
    const failed: FetchRun = { ...RUN, id: 2, source: 'linkedin', ok: false, fetched_count: 0, error_code: 'rate_limited', error: 'python: HTTP 429 token-ish-detail' }
    setup({ data: summary({ latest_linkedin_run: failed }) })
    expect(await screen.findByText(/LinkedIn: hace 3 horas · pidió bajar el ritmo/)).toBeInTheDocument()
    expect(screen.queryByText(/token-ish-detail|HTTP 429/)).not.toBeInTheDocument()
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

  it('dismissing asks for a category and an optional note', async () => {
    const { fetch, user } = setup({
      handler: (_url, init) => (init.method === 'POST' ? jsonResponse(opportunity({ status: 'dismissed' })) : undefined),
    })
    const card = await screen.findByRole('article', { name: 'Senior Python Developer' })
    await user.click(within(card).getByRole('button', { name: 'Descartar' }))
    const dialog = await screen.findByRole('dialog', { name: 'Descartar oportunidad' })
    const confirm = within(dialog).getByRole('button', { name: 'Descartar' })
    // The category is required: nothing is sent until one is chosen.
    expect(confirm).toBeDisabled()
    await chooseOption(user, within(dialog).getByLabelText('Categoría'), 'Inglés')
    await user.type(within(dialog).getByLabelText('Nota (opcional)'), 'Pide inglés C2')
    await user.click(confirm)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(calls(fetch, 'POST')).toEqual([['/api/opportunities/1/dismiss/', '{"category":"english","note":"Pide inglés C2"}']])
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
    // The cost note is said once above the list, not inside each card.
    expect(screen.getByText(/Cada análisis usa claude-haiku-5-5/)).toBeInTheDocument()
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
    const keywords = await screen.findByRole('textbox', { name: 'Palabras clave' })
    await user.type(keywords, 'python, react{Enter}')
    expect(screen.getByRole('button', { name: 'Quitar react' })).toBeInTheDocument()
    await user.click(screen.getByLabelText('Remoto'))
    await user.click(screen.getByLabelText('Remoto LATAM (toda la región)'))
    await user.type(screen.getByLabelText('Salario mínimo (USD brutos por mes)'), '2500')
    await user.click(screen.getByRole('button', { name: 'Guardar preferencias' }))
    await waitFor(() => expect(calls(fetch, 'PUT')).toHaveLength(1))
    expect(JSON.parse(String(calls(fetch, 'PUT')[0][1]))).toEqual({
      keywords: ['python', 'react'],
      post_queries: [],
      work_modes: ['remote'],
      countries: ['latam'],
      min_salary_usd: 2500,
      seniorities: [],
      enabled: true,
      max_english_level: 'any',
      english_unspecified: 'allow',
      blocked_phrases: [],
      blocked_companies: [],
      max_age_days: null,
      jobs_limit_per_keyword: null,
      max_keywords_per_run: null,
      posts_per_query: null,
      posts_max_queries: null,
    })
  })
  it('shows the shared search parameters in the preferences panel, in Spanish', async () => {
    const { user } = setup()
    await user.click(await screen.findByRole('button', { name: 'Preferencias' }))
    for (const name of ['Qué busco', 'Qué acepto', 'Qué rechazo', 'Ajuste fino', 'Límites y presupuesto actuales']) {
      expect(await screen.findByRole('region', { name })).toBeInTheDocument()
    }
  })

  it('refreshes the list and the counts after "dismiss matching now"', async () => {
    const preview = { affected: 1, by_rule: { blocked_company: 1 }, by_source: { getonboard: 1 }, by_kind: { job: 1 }, samples: [], scanned: 4, truncated: false }
    const apply = { dismissed: 1, by_rule: { blocked_company: 1 }, by_source: { getonboard: 1 }, by_kind: { job: 1 }, scanned: 4, truncated: false }
    const { fetch, user } = setup({
      handler: (url) => (url === '/api/opportunities/rules/preview/' ? jsonResponse(preview) : url === '/api/opportunities/rules/apply/' ? jsonResponse(apply) : undefined),
    })
    await user.click(await screen.findByRole('button', { name: 'Preferencias' }))
    await user.click(await screen.findByRole('button', { name: 'Previsualizar efecto' }))
    await screen.findByText('1 de 4 avisos nuevos se descartaría')
    const before = fetch.mock.calls.filter(([url]) => String(url).startsWith('/api/opportunities/?') || String(url).startsWith('/api/opportunities/summary/')).length
    await user.click(screen.getByRole('button', { name: 'Descartar coincidentes ahora' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Descartar ahora' }))
    await waitFor(() =>
      expect(fetch.mock.calls.filter(([url]) => String(url).startsWith('/api/opportunities/?') || String(url).startsWith('/api/opportunities/summary/')).length).toBeGreaterThan(before),
    )
  })

  describe('source and kind filters', () => {
    const urls = (fetch: ReturnType<typeof vi.fn>) => fetch.mock.calls.map(([url]) => String(url))
    const listUrls = (fetch: ReturnType<typeof vi.fn>) => urls(fetch).filter((u) => u.startsWith('/api/opportunities/?'))

    it('filters by source from a dropdown with counts, keeps it in the URL and sends it to the list and the summary', async () => {
      const { fetch, user } = setup({ data: summary({ by_source: { getonboard: 4, linkedin: 0, linkedin_post: 7 } }) })
      await screen.findByRole('article', { name: 'Senior Python Developer' })
      const button = screen.getByRole('button', { name: 'Fuentes: Todas' })
      expect(button).toHaveAttribute('aria-haspopup', 'true')
      expect(button).toHaveAttribute('aria-expanded', 'false')
      await user.click(button)
      const group = screen.getByRole('group', { name: 'Fuentes' })
      for (const name of ['Get on Board (4)', 'LinkedIn Jobs (0)', 'LinkedIn Posts (7)']) {
        expect(within(group).getByRole('checkbox', { name })).not.toBeChecked()
      }
      await user.click(within(group).getByRole('checkbox', { name: 'LinkedIn Posts (7)' }))
      await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('source=linkedin_post'))
      await waitFor(() => expect(urls(fetch)).toContain('/api/opportunities/summary/?source=linkedin_post'))
      await waitFor(() => expect(listUrls(fetch).some((u) => u.includes('source=linkedin_post'))).toBe(true))
      expect(screen.getByRole('button', { name: 'Fuentes: LinkedIn Posts' })).toBeInTheDocument()
      await user.click(within(screen.getByRole('group', { name: 'Fuentes' })).getByRole('checkbox', { name: 'Get on Board (4)' }))
      await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('source=getonboard%2Clinkedin_post'))
      // Checking every source is the same as no filter.
      await user.click(within(screen.getByRole('group', { name: 'Fuentes' })).getByRole('checkbox', { name: 'LinkedIn Jobs (0)' }))
      await waitFor(() => expect(screen.getByTestId('location')).not.toHaveTextContent('source'))
      expect(screen.getByRole('button', { name: 'Fuentes: Todas' })).toBeInTheDocument()
    })

    it('reads source and kind from the URL, falling back when they are invalid', async () => {
      const { fetch } = setup({ path: '/opportunities?source=bogus,linkedin&kind=weird' })
      await screen.findByRole('article', { name: 'Senior Python Developer' })
      expect(urls(fetch)).toContain('/api/opportunities/summary/?source=linkedin')
      expect(listUrls(fetch).every((u) => u.includes('source=linkedin') && !u.includes('kind='))).toBe(true)
      expect(screen.getByRole('button', { name: 'Fuentes: LinkedIn Jobs' })).toBeInTheDocument()
    })

    it('closes the source dropdown with Escape', async () => {
      const { user } = setup()
      await screen.findByRole('article', { name: 'Senior Python Developer' })
      const button = screen.getByRole('button', { name: 'Fuentes: Todas' })
      await user.click(button)
      expect(screen.getByRole('group', { name: 'Fuentes' })).toBeInTheDocument()
      await user.keyboard('{Escape}')
      expect(screen.queryByRole('group', { name: 'Fuentes' })).not.toBeInTheDocument()
    })

    it('a segmented control narrows to jobs or posts, with the counts of that kind', async () => {
      const by_kind = {
        job: { new: 1, saved: 0, dismissed: 0, applied: 0 },
        post: { new: 3, saved: 2, dismissed: 0, applied: 0 },
      }
      const { fetch, user } = setup({ data: summary({ by_kind, counts: { new: 4, saved: 2, dismissed: 0, applied: 0 } }) })
      expect(await screen.findByRole('tab', { name: 'Nuevas (4)' })).toBeInTheDocument()
      const group = screen.getByRole('group', { name: 'Tipo' })
      expect(within(group).getByRole('button', { name: 'Todo' })).toHaveAttribute('aria-pressed', 'true')
      await user.click(within(group).getByRole('button', { name: 'Publicaciones' }))
      expect(await screen.findByRole('tab', { name: 'Nuevas (3)' })).toBeInTheDocument()
      expect(screen.getByRole('tab', { name: 'Guardadas (2)' })).toBeInTheDocument()
      expect(screen.getByTestId('location')).toHaveTextContent('kind=post')
      expect(within(group).getByRole('button', { name: 'Publicaciones' })).toHaveAttribute('aria-pressed', 'true')
      await waitFor(() => expect(listUrls(fetch).some((u) => u.includes('kind=post'))).toBe(true))
      await user.click(within(group).getByRole('button', { name: 'Empleos' }))
      expect(await screen.findByRole('tab', { name: 'Nuevas (1)' })).toBeInTheDocument()
      await user.click(within(group).getByRole('button', { name: 'Todo' }))
      expect(await screen.findByRole('tab', { name: 'Nuevas (4)' })).toBeInTheDocument()
      expect(screen.getByTestId('location')).not.toHaveTextContent('kind')
    })

    it('goes back to the first page when a filter changes', async () => {
      const { fetch, user } = setup({
        handler: (url) => (url.startsWith('/api/opportunities/?') ? jsonResponse({ count: 30, next: null, previous: null, results: [opportunity()] }) : undefined),
      })
      await screen.findByRole('article', { name: 'Senior Python Developer' })
      await user.click(screen.getByRole('button', { name: 'Siguiente' }))
      await waitFor(() => expect(listUrls(fetch).some((u) => u.includes('page=2'))).toBe(true))
      fetch.mockClear()
      await user.click(within(screen.getByRole('group', { name: 'Tipo' })).getByRole('button', { name: 'Publicaciones' }))
      await waitFor(() => expect(listUrls(fetch).length).toBeGreaterThan(0))
      expect(listUrls(fetch).every((u) => u.includes('page=1'))).toBe(true)
    })

    it('an empty source filter is not the first-run state', async () => {
      setup({
        path: '/opportunities?source=linkedin',
        data: summary({ counts: { new: 0, saved: 0, dismissed: 0, applied: 0 }, by_source: { getonboard: 5, linkedin: 0, linkedin_post: 0 } }),
        items: [],
      })
      expect(await screen.findByText('No hay oportunidades nuevas. Apretá Buscar ahora o esperá a la búsqueda diaria.')).toBeInTheDocument()
      expect(screen.queryByRole('heading', { name: 'Preferencias de búsqueda' })).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Preferencias' })).toBeEnabled()
    })
  })

  describe('search selector and result', () => {
    const KEY = 'opportunities.runSources'
    const runCalls = (fetch: ReturnType<typeof vi.fn>) => calls(fetch, 'POST').filter(([url]) => url === '/api/opportunities/run/')

    it('starts with the three sources, persists a change and sends only a subset', async () => {
      const { fetch, user } = setup({
        handler: (url, init) => (init.method === 'POST' && url === '/api/opportunities/run/' ? jsonResponse({ ...RUN, sources: [] }) : undefined),
      })
      const selector = await screen.findByRole('button', { name: 'Buscar en…: Todas las fuentes' })
      await user.click(selector)
      const group = screen.getByRole('group', { name: 'Buscar en…' })
      for (const name of ['Get on Board', 'LinkedIn Jobs', 'LinkedIn Posts']) expect(within(group).getByRole('checkbox', { name })).toBeChecked()
      await user.click(within(group).getByRole('checkbox', { name: 'LinkedIn Posts' }))
      expect(JSON.parse(localStorage.getItem(KEY) ?? 'null')).toEqual(['getonboard', 'linkedin'])
      await user.keyboard('{Escape}')
      await user.click(screen.getByRole('button', { name: 'Buscar ahora' }))
      await waitFor(() => expect(runCalls(fetch)).toEqual([['/api/opportunities/run/', '{"sources":["getonboard","linkedin"]}']]))
    })

    it('keeps at least one source selected and says why', async () => {
      const { user } = setup()
      await user.click(await screen.findByRole('button', { name: 'Buscar en…: Todas las fuentes' }))
      const group = screen.getByRole('group', { name: 'Buscar en…' })
      await user.click(within(group).getByRole('checkbox', { name: 'LinkedIn Posts' }))
      await user.click(within(group).getByRole('checkbox', { name: 'LinkedIn Jobs' }))
      expect(within(group).getByRole('checkbox', { name: 'Get on Board' })).toBeDisabled()
      expect(within(group).getByText('Dejá al menos una fuente seleccionada.')).toBeInTheDocument()
      expect(JSON.parse(localStorage.getItem(KEY) ?? 'null')).toEqual(['getonboard'])
    })

    it('restores the stored selection, and falls back to all sources when it is malformed', async () => {
      localStorage.setItem(KEY, JSON.stringify(['linkedin_post']))
      setup()
      expect(await screen.findByRole('button', { name: 'Buscar en…: LinkedIn Posts' })).toBeInTheDocument()
    })

    it('ignores a malformed stored selection', async () => {
      localStorage.setItem(KEY, '{oops')
      setup()
      expect(await screen.findByRole('button', { name: 'Buscar en…: Todas las fuentes' })).toBeInTheDocument()
    })

    it('works when storage is blocked', async () => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('blocked')
      })
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('blocked')
      })
      const { user } = setup()
      await user.click(await screen.findByRole('button', { name: 'Buscar en…: Todas las fuentes' }))
      await user.click(screen.getByRole('checkbox', { name: 'LinkedIn Posts' }))
      expect(screen.getByRole('button', { name: 'Buscar en…: Get on Board, LinkedIn Jobs' })).toBeInTheDocument()
      vi.restoreAllMocks()
    })

    it('shows progress while searching and does not submit twice', async () => {
      let finish: (response: Response) => void = () => {}
      const pending = new Promise<Response>((resolve) => {
        finish = resolve
      })
      const { fetch, user } = setup({ handler: (url, init) => (init.method === 'POST' && url === '/api/opportunities/run/' ? pending : undefined) })
      const button = await screen.findByRole('button', { name: 'Buscar ahora' })
      await user.click(button)
      const busy = await screen.findByRole('button', { name: 'Buscando…' })
      expect(busy).toBeDisabled()
      expect(screen.getByText('Buscando. Puede tardar unos minutos; dejá esta página abierta.')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /^Buscar en…/ })).toBeDisabled()
      await user.click(busy)
      expect(runCalls(fetch)).toHaveLength(1)
      finish(jsonResponse({ ...RUN, sources: [] }))
      expect(await screen.findByRole('button', { name: 'Buscar ahora' })).toBeEnabled()
      expect(screen.queryByText(/Puede tardar unos minutos/)).not.toBeInTheDocument()
    })

    it('lists what each source did after the search', async () => {
      const sources: SourceOutcome[] = [
        { source: 'getonboard', status: 'ran', reason: null, fetched_count: 30, new_count: 5 },
        { source: 'linkedin', status: 'partial', reason: 'time', fetched_count: 8, new_count: 1 },
        { source: 'linkedin_post', status: 'failed', reason: 'error', fetched_count: 0, new_count: 0 },
      ]
      const { user } = setup({
        handler: (url, init) => (init.method === 'POST' && url === '/api/opportunities/run/' ? jsonResponse({ ...RUN, new_count: 5, sources }) : undefined),
      })
      await user.click(await screen.findByRole('button', { name: 'Buscar ahora' }))
      const result = await screen.findByRole('region', { name: 'Resultado de la búsqueda' })
      const lines = within(result).getAllByRole('listitem').map((li) => li.textContent)
      expect(lines).toEqual(['Get on Board: 30 encontradas, 5 nuevas', 'LinkedIn Jobs: parcial, 8 encontradas, 1 nueva', 'LinkedIn Posts: falló'])
      expect(await screen.findByText('Búsqueda lista: 6 oportunidades nuevas.')).toBeInTheDocument()
      await user.click(within(result).getByRole('button', { name: 'Cerrar resultado' }))
      expect(screen.queryByRole('region', { name: 'Resultado de la búsqueda' })).not.toBeInTheDocument()
    })

    it('explains every reason a source was skipped, without raw backend text', async () => {
      const skipped = (reason: SourceOutcome['reason'], extra: Partial<SourceOutcome> = {}): SourceOutcome => ({
        source: 'linkedin',
        status: 'skipped',
        reason,
        fetched_count: 0,
        new_count: 0,
        ...extra,
      })
      const sources = [
        skipped('no_token'),
        skipped('cooldown', { retry_after_seconds: 1500 }),
        skipped('budget'),
        skipped('time'),
        skipped('in_progress'),
        skipped('error'),
        skipped(null),
      ]
      const { user } = setup({
        handler: (url, init) =>
          init.method === 'POST' && url === '/api/opportunities/run/'
            ? jsonResponse({ ...RUN, sources: sources.map((s) => ({ ...s, error: 'apify_api_SECRET' })) })
            : undefined,
      })
      await user.click(await screen.findByRole('button', { name: 'Buscar ahora' }))
      const result = await screen.findByRole('region', { name: 'Resultado de la búsqueda' })
      expect(within(result).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
        'LinkedIn Jobs: no está configurada',
        'LinkedIn Jobs: probá de nuevo en 25 min',
        'LinkedIn Jobs: se alcanzó el presupuesto mensual',
        'LinkedIn Jobs: no quedó tiempo en esta búsqueda; ejecutala sola',
        'LinkedIn Jobs: ya hay una búsqueda en curso',
        'LinkedIn Jobs: no se pudo buscar',
        'LinkedIn Jobs: nada que buscar o todavía no toca',
      ])
      expect(document.body).not.toHaveTextContent('SECRET')
    })

    it('tells when a search is already running (409)', async () => {
      const { user } = setup({
        handler: (url, init) =>
          init.method === 'POST' && url === '/api/opportunities/run/'
            ? jsonResponse({ code: 'run_in_progress', detail: 'A search is already running. Try again in a minute.' }, 409)
            : undefined,
      })
      await user.click(await screen.findByRole('button', { name: 'Buscar ahora' }))
      expect(await screen.findByText('Ya hay una búsqueda en curso. Probá de nuevo en un minuto.')).toBeInTheDocument()
      expect(screen.queryByRole('region', { name: 'Resultado de la búsqueda' })).not.toBeInTheDocument()
    })

    it('shows a validation error (400) with the error component', async () => {
      const { user } = setup({
        handler: (url, init) =>
          init.method === 'POST' && url === '/api/opportunities/run/' ? jsonResponse({ sources: ['Use a non-empty list of unique sources.'] }, 400) : undefined,
      })
      await user.click(await screen.findByRole('button', { name: 'Buscar ahora' }))
      expect(await screen.findByText(/Use a non-empty list of unique sources/)).toHaveAttribute('role', 'alert')
    })
  })

  describe('LinkedIn Posts status line', () => {
    it('shows the LinkedIn Posts run next to the others, and nothing without one', async () => {
      setup({ data: summary({ latest_linkedin_post_run: { ...RUN, id: 3, source: 'linkedin_post', new_count: 5 } }) })
      expect(await screen.findByText('LinkedIn Posts: hace 3 horas · 5 nuevas')).toBeInTheDocument()
    })

    it('says how many stored posts wait for analysis, in the same line, only when there are some', async () => {
      const posts = { ...RUN, id: 3, source: 'linkedin_post', new_count: 5 } as FetchRun
      setup({ data: summary({ latest_linkedin_post_run: posts, posts_pending_analysis: 3 }) })
      expect(await screen.findByText('LinkedIn Posts: hace 3 horas · 5 nuevas · 3 posts esperando análisis')).toBeInTheDocument()
    })

    it('shows the singular, and nothing extra at zero', async () => {
      const posts = { ...RUN, id: 3, source: 'linkedin_post', new_count: 5 } as FetchRun
      setup({ data: summary({ latest_linkedin_post_run: posts, posts_pending_analysis: 1 }) })
      expect(await screen.findByText(/· 1 post esperando análisis$/)).toBeInTheDocument()
    })

    it('does not mention waiting posts when none wait', async () => {
      const posts = { ...RUN, id: 3, source: 'linkedin_post', new_count: 5 } as FetchRun
      setup({ data: summary({ latest_linkedin_post_run: posts, posts_pending_analysis: 0 }) })
      expect(await screen.findByText('LinkedIn Posts: hace 3 horas · 5 nuevas')).toBeInTheDocument()
      expect(screen.queryByText(/esperando análisis/)).not.toBeInTheDocument()
    })

    it('maps a failure to a short text, never the raw error', async () => {
      const failed: FetchRun = { ...RUN, id: 3, source: 'linkedin_post', ok: false, fetched_count: 0, error_code: 'rate_limited', error: 'HTTP 429 token-ish-detail' }
      setup({ data: summary({ latest_linkedin_post_run: failed }) })
      expect(await screen.findByText(/LinkedIn Posts: hace 3 horas · pidió bajar el ritmo/)).toBeInTheDocument()
      expect(screen.queryByText(/token-ish-detail/)).not.toBeInTheDocument()
    })
  })
})

describe('InboxPage grid view', () => {
  const listUrls = (fetch: ReturnType<typeof vi.fn>) => fetch.mock.calls.map(([url]) => String(url)).filter((u) => u.startsWith('/api/opportunities/?'))
  const lastListUrl = (fetch: ReturnType<typeof vi.fn>) => listUrls(fetch).at(-1) ?? ''
  const header = (name: string) => screen.getByRole('columnheader', { name })

  it('shows cards by default, switches to the grid and keeps the choice in the URL', async () => {
    const { user } = setup()
    await screen.findByRole('article', { name: 'Senior Python Developer' })
    const group = screen.getByRole('group', { name: 'Vista' })
    expect(within(group).getByRole('button', { name: 'Tarjetas' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('table')).not.toBeInTheDocument()

    await user.click(within(group).getByRole('button', { name: 'Grilla' }))
    expect(await screen.findByRole('table', { name: 'Oportunidades' })).toBeInTheDocument()
    expect(screen.getByTestId('location')).toHaveTextContent('view=grid')
    expect(within(group).getByRole('button', { name: 'Grilla' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('article')).not.toBeInTheDocument()

    await user.click(within(group).getByRole('button', { name: 'Tarjetas' }))
    expect(await screen.findByRole('article', { name: 'Senior Python Developer' })).toBeInTheDocument()
    expect(screen.getByTestId('location')).not.toHaveTextContent('view')
  })

  it('opens straight in the grid from the URL, one row per opportunity with its key fields and actions', async () => {
    setup({
      path: '/opportunities?view=grid',
      items: [opportunity(), opportunity({ id: 2, title: 'Data Engineer', company_name: 'Globex', source: 'linkedin', url: 'https://www.linkedin.com/jobs/view/2', ai_score: 71, ai_analyzed_at: '2026-11-05T13:00:00Z' })],
    })
    const table = await screen.findByRole('table', { name: 'Oportunidades' })
    // The scroll container keeps a wide table from widening the page.
    expect(table.parentElement).toHaveClass('overflow-x-auto')
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(2)
    const first = rows[0]
    expect(within(first).getByRole('link', { name: /Ver aviso en Get on Board: Senior Python Developer/ })).toHaveAttribute('href', 'https://www.getonbrd.com/jobs/senior-python')
    expect(within(first).getByText('Acme')).toBeInTheDocument()
    expect(within(first).getByText('Get on Board')).toHaveAttribute('data-source', 'getonboard')
    expect(within(first).getByText('Remoto')).toBeInTheDocument()
    expect(within(first).getByText('Argentina')).toBeInTheDocument()
    expect(within(first).getByText('USD 3.000 – 4.000 / mes')).toBeInTheDocument()
    expect(within(first).getByText('Coincidencia 82/100')).toBeInTheDocument()
    expect(within(first).getByText('05/11/2026')).toBeInTheDocument()
    expect(within(first).getByRole('button', { name: 'Postular' })).toBeInTheDocument()
    expect(within(first).getByRole('button', { name: 'Descartar' })).toBeInTheDocument()
    const second = rows[1]
    expect(within(second).getByText('LinkedIn Jobs')).toHaveAttribute('data-source', 'linkedin')
    expect(within(second).getByText('71')).toBeInTheDocument()
  })

  it('sorts by a column on the server: ascending, then descending, then ascending again', async () => {
    const { fetch, user } = setup({ path: '/opportunities?view=grid' })
    await screen.findByRole('table', { name: 'Oportunidades' })
    // The default order (best match first) shows on its column.
    expect(header('Coincidencia')).toHaveAttribute('aria-sort', 'descending')
    expect(header('Título')).toHaveAttribute('aria-sort', 'none')
    expect(lastListUrl(fetch)).toContain('ordering=-score')

    const title = within(header('Título')).getByRole('button', { name: 'Título' })
    await user.click(title)
    await waitFor(() => expect(lastListUrl(fetch)).toContain('ordering=title'))
    expect(header('Título')).toHaveAttribute('aria-sort', 'ascending')
    expect(header('Coincidencia')).toHaveAttribute('aria-sort', 'none')
    expect(screen.getByTestId('location')).toHaveTextContent('sort=title')

    await user.click(within(header('Título')).getByRole('button', { name: 'Título' }))
    await waitFor(() => expect(lastListUrl(fetch)).toContain('ordering=-title'))
    expect(header('Título')).toHaveAttribute('aria-sort', 'descending')
    expect(screen.getByTestId('location')).toHaveTextContent('sort=-title')

    await user.click(within(header('Título')).getByRole('button', { name: 'Título' }))
    // Back to a cached page: the URL and the header say so (the list may come from the cache).
    await waitFor(() => expect(screen.getByTestId('location').textContent).toMatch(/sort=title(&|$)/))
    expect(header('Título')).toHaveAttribute('aria-sort', 'ascending')

    // Another column starts ascending.
    await user.click(within(header('Encontrada')).getByRole('button', { name: 'Encontrada' }))
    await waitFor(() => expect(lastListUrl(fetch)).toContain('ordering=fetched_at'))
    expect(header('Encontrada')).toHaveAttribute('aria-sort', 'ascending')
    expect(header('Título')).toHaveAttribute('aria-sort', 'none')
  })

  it('keeps the filters and goes back to the first page when the order changes', async () => {
    const { fetch, user } = setup({
      path: '/opportunities?view=grid&source=linkedin&kind=job',
      handler: (url) => (url.startsWith('/api/opportunities/?') ? jsonResponse({ count: 30, next: null, previous: null, results: [opportunity()] }) : undefined),
    })
    await screen.findByRole('table', { name: 'Oportunidades' })
    await user.click(screen.getByRole('button', { name: 'Siguiente' }))
    await waitFor(() => expect(lastListUrl(fetch)).toContain('page=2'))
    await user.click(within(header('Empresa')).getByRole('button', { name: 'Empresa' }))
    await waitFor(() => expect(lastListUrl(fetch)).toContain('ordering=company_name'))
    const url = lastListUrl(fetch)
    expect(url).toContain('source=linkedin')
    expect(url).toContain('kind=job')
    expect(url).toContain('status=new')
    expect(url).toContain('page=1')
  })

  it('keeps the previous rows on screen, marked busy, while a new order loads', async () => {
    let release: () => void = () => {}
    const { user } = setup({
      path: '/opportunities?view=grid',
      handler: (url) =>
        url.startsWith('/api/opportunities/?') && url.includes('ordering=title')
          ? new Promise<Response>((resolve) => (release = () => resolve(jsonResponse(paginated([opportunity({ id: 2, title: 'Backend Engineer' })])))))
          : undefined,
    })
    const table = await screen.findByRole('table', { name: 'Oportunidades' })
    await user.click(within(header('Título')).getByRole('button', { name: 'Título' }))

    // No skeleton flash: the same table and its rows stay, dimmed and busy, until the answer arrives.
    expect(screen.queryByTestId('skeleton')).not.toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'Oportunidades' })).toBe(table)
    expect(within(table).getByText('Senior Python Developer')).toBeInTheDocument()
    expect(table.closest('[aria-busy]')).toHaveAttribute('aria-busy', 'true')

    release()
    expect(await within(table).findByText('Backend Engineer')).toBeInTheDocument()
    expect(table.closest('[aria-busy]')).toHaveAttribute('aria-busy', 'false')
  })

  it('reads the order from the URL and ignores an unknown one', async () => {
    const { fetch } = setup({ path: '/opportunities?view=grid&sort=-published_at' })
    await screen.findByRole('table', { name: 'Oportunidades' })
    expect(header('Publicada')).toHaveAttribute('aria-sort', 'descending')
    expect(lastListUrl(fetch)).toContain('ordering=-published_at')
  })

  it('falls back to the best match first for an order it does not know', async () => {
    const { fetch } = setup({ path: '/opportunities?view=grid&sort=description' })
    await screen.findByRole('table', { name: 'Oportunidades' })
    expect(header('Coincidencia')).toHaveAttribute('aria-sort', 'descending')
    expect(listUrls(fetch).every((u) => u.includes('ordering=-score'))).toBe(true)
  })

  it('the cards keep the order chosen in the grid and name it in the sort control', async () => {
    const { fetch } = setup({ path: '/opportunities?sort=-company_name' })
    await screen.findByRole('article', { name: 'Senior Python Developer' })
    expect(lastListUrl(fetch)).toContain('ordering=-company_name')
    const select = screen.getByRole('combobox', { name: 'Ordenar por' })
    expect(select).toHaveValue('-company_name')
    expect(select).toHaveTextContent('Empresa (descendente)')
    expect(await hasOption(userEvent.setup(), select, 'Empresa (descendente)')).toBe(true)
  })

  it('the cards show the source badge in its color', async () => {
    setup({ items: [opportunity({ source: 'linkedin_post', kind: 'job' })] })
    const card = await screen.findByRole('article', { name: 'Senior Python Developer' })
    expect(within(card).getByText('LinkedIn Posts')).toHaveAttribute('data-source', 'linkedin_post')
    expect(card.className).toContain('border-l-teal-500')
  })
})

describe('InboxPage triage', () => {
  const two = () => [opportunity(), opportunity({ id: 2, title: 'Data Engineer', company_name: 'Globex', external_id: 'data-eng' })]
  const rows = () => within(screen.getByRole('list', { name: 'Oportunidades' })).getAllByRole('listitem')

  it('lists the opportunities as rows and shows the selected one in full', async () => {
    setup({ items: two() })
    expect(await screen.findByRole('article', { name: 'Senior Python Developer' })).toBeInTheDocument()
    expect(rows()).toHaveLength(2)
    expect(rows()[0]).toHaveAttribute('aria-current', 'true')
    expect(rows()[1]).not.toHaveAttribute('aria-current')
    expect(within(rows()[1]).getByText('Globex')).toBeInTheDocument()
    // Only the selected opportunity is expanded: one card, not one per row.
    expect(screen.getAllByRole('article')).toHaveLength(1)
  })

  it('selects a row with a click', async () => {
    const { user } = setup({ items: two() })
    await screen.findByRole('article', { name: 'Senior Python Developer' })
    await user.click(within(rows()[1]).getByRole('button', { name: 'Data Engineer' }))
    expect(await screen.findByRole('article', { name: 'Data Engineer' })).toBeInTheDocument()
    expect(rows()[1]).toHaveAttribute('aria-current', 'true')
  })

  it('moves through the list with J and K', async () => {
    const { user } = setup({ items: two() })
    await screen.findByRole('article', { name: 'Senior Python Developer' })
    await user.keyboard('j')
    expect(await screen.findByRole('article', { name: 'Data Engineer' })).toBeInTheDocument()
    await user.keyboard('j')
    expect(screen.getByRole('article', { name: 'Data Engineer' })).toBeInTheDocument()
    await user.keyboard('k')
    expect(await screen.findByRole('article', { name: 'Senior Python Developer' })).toBeInTheDocument()
  })

  it('applies to the selected opportunity with P', async () => {
    const { fetch, user } = setup({
      items: two(),
      handler: (url, init) =>
        init.method === 'POST' && url === '/api/opportunities/2/apply/' ? jsonResponse(opportunity({ id: 2, status: 'applied', application: 9 }), 201) : undefined,
    })
    await screen.findByRole('article', { name: 'Senior Python Developer' })
    await user.keyboard('jp')
    await waitFor(() => expect(calls(fetch, 'POST')).toEqual([['/api/opportunities/2/apply/', '{}']]))
    expect(await screen.findByRole('link', { name: 'Abrir la postulación' })).toHaveAttribute('href', '/applications/9')
  })

  it('saves with G and analyzes with A', async () => {
    const { fetch, user } = setup({
      handler: (_url, init) => (init.method === 'POST' ? jsonResponse(opportunity()) : undefined),
    })
    await screen.findByRole('article', { name: 'Senior Python Developer' })
    await user.keyboard('g')
    await waitFor(() => expect(calls(fetch, 'POST')).toEqual([['/api/opportunities/1/save/', '{}']]))
    await user.keyboard('a')
    await waitFor(() => expect(calls(fetch, 'POST')).toContainEqual(['/api/opportunities/1/analyze/', '{}']))
  })

  it('opens the dismiss dialog with D, and the dialog keeps its keys', async () => {
    const { fetch, user } = setup()
    await screen.findByRole('article', { name: 'Senior Python Developer' })
    await user.keyboard('d')
    const dialog = await screen.findByRole('dialog', { name: 'Descartar oportunidad' })
    await user.type(within(dialog).getByLabelText('Nota (opcional)'), 'pga')
    expect(calls(fetch, 'POST')).toEqual([])
  })

  it('ignores an action the selected opportunity does not allow', async () => {
    const { fetch, user } = setup({ items: [opportunity({ status: 'dismissed' })], path: '/opportunities?status=dismissed' })
    await screen.findByRole('article', { name: 'Senior Python Developer' })
    await user.keyboard('dp')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(calls(fetch, 'POST')).toEqual([])
  })

  it('shows the keyboard shortcuts and the AI cost note once for the whole list', async () => {
    setup({ items: two() })
    await screen.findByRole('article', { name: 'Senior Python Developer' })
    expect(screen.getByRole('group', { name: 'Atajos de teclado' })).toHaveTextContent('J')
    expect(screen.getAllByText(/Cada análisis usa claude-haiku-5-5/)).toHaveLength(1)
  })
})

describe('InboxPage triage safety', () => {
  const two = () => [opportunity(), opportunity({ id: 2, title: 'Data Engineer', company_name: 'Globex', external_id: 'data-eng' })]
  const rows = () => within(screen.getByRole('list', { name: 'Oportunidades' })).getAllByRole('listitem')

  it('stays on the first row when K is pressed there', async () => {
    const { user } = setup({ items: two() })
    await screen.findByRole('article', { name: 'Senior Python Developer' })
    await user.keyboard('k')
    expect(rows()[0]).toHaveAttribute('aria-current', 'true')
  })

  it('does not repeat an action while the key is held down', async () => {
    const { fetch } = setup({ handler: (_url, init) => (init.method === 'POST' ? jsonResponse(opportunity()) : undefined) })
    await screen.findByRole('article', { name: 'Senior Python Developer' })
    fireEvent.keyDown(document.body, { key: 'g' })
    fireEvent.keyDown(document.body, { key: 'g', repeat: true })
    fireEvent.keyDown(document.body, { key: 'g', repeat: true })
    await waitFor(() => expect(calls(fetch, 'POST')).toHaveLength(1))
  })

  it('goes back to the first row when the list changes, so keys never act on an unseen row', async () => {
    const { user } = setup({ items: two() })
    await screen.findByRole('article', { name: 'Senior Python Developer' })
    await user.keyboard('j')
    expect(await screen.findByRole('article', { name: 'Data Engineer' })).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: /Guardadas/ }))
    expect(await screen.findByRole('article', { name: 'Senior Python Developer' })).toBeInTheDocument()
    expect(rows()[0]).toHaveAttribute('aria-current', 'true')
  })

  it('also starts over when a filter narrows the same tab', async () => {
    const { user } = setup({ items: two() })
    await screen.findByRole('article', { name: 'Senior Python Developer' })
    await user.keyboard('j')
    expect(await screen.findByRole('article', { name: 'Data Engineer' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Empleos' }))
    expect(await screen.findByRole('article', { name: 'Senior Python Developer' })).toBeInTheDocument()
  })
})

describe('InboxPage triage with the sort select open', () => {
  it('keeps the triage keys quiet while the select list is open or focused', async () => {
    const { fetch, user } = setup({ handler: (_url, init) => (init.method === 'POST' ? jsonResponse(opportunity()) : undefined) })
    await screen.findByRole('article', { name: 'Senior Python Developer' })
    const sort = screen.getByRole('combobox', { name: 'Ordenar por' })
    await user.click(sort)
    expect(screen.getByRole('listbox')).toBeInTheDocument()
    // Letters go to the list's type-ahead, never to save, dismiss or apply.
    await user.keyboard('gdpa')
    expect(calls(fetch, 'POST')).toEqual([])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
