import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../../shared/i18n'
import { createTestQueryClient } from '../../../test/render'
import type { Opportunity } from '../model/types'
import { OpportunityCard } from './OpportunityCard'
import { OpportunityGrid } from './OpportunityGrid'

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
    external_id: 'x',
    url: 'https://www.getonbrd.com/jobs/x',
    title: 'Senior Python Developer',
    company_name: 'Acme',
    description: 'Line 1\nLine 2',
    salary_min: null,
    salary_max: null,
    salary_currency: '',
    salary_period: '',
    work_mode: 'remote',
    location: '',
    countries: [],
    seniority: '',
    tags: [],
    published_at: null,
    applications_count: null,
    score: 80,
    reasons: [],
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
    english_level: '',
    rule_evidence: '',
    fetched_at: '2026-11-05T12:00:00Z',
    ...extra,
  } as Opportunity
}

const POST = {
  source: 'linkedin_post',
  kind: 'post',
  url: 'https://www.linkedin.com/feed/update/urn:li:activity:1',
  title: 'Backend Engineer',
  company_name: '',
  author_name: 'Jane Doe',
  author_headline: 'Tech Recruiter at Acme',
  author_url: 'https://www.linkedin.com/in/jane',
  contact_channel: 'email',
  contact_value: 'jobs@acme.io',
  description: 'We are hiring a backend engineer.\nSend your CV.',
} as const

function renderCard(o: Opportunity) {
  vi.stubGlobal('fetch', vi.fn())
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <MemoryRouter>
        <OpportunityCard opportunity={o} onApplied={() => {}} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => i18n.changeLanguage('en'))
afterEach(() => vi.unstubAllGlobals())

describe('OpportunityCard source badge', () => {
  it.each([
    ['getonboard', 'Get on Board'],
    ['linkedin', 'LinkedIn Jobs'],
    ['linkedin_post', 'LinkedIn Posts'],
  ] as const)('shows the %s source as text', (source, label) => {
    renderCard(opportunity({ source, kind: source === 'linkedin_post' ? 'post' : 'job' }))
    const card = screen.getByRole('article')
    expect(within(card).getByText(label)).toBeInTheDocument()
  })

  it('keeps the job posting link wording', () => {
    renderCard(opportunity({ source: 'linkedin', url: 'https://www.linkedin.com/jobs/view/1' }))
    expect(screen.getByRole('link', { name: /View posting on LinkedIn Jobs/ })).toHaveAttribute('href', 'https://www.linkedin.com/jobs/view/1')
  })

  it('shows no author or contact on a job', () => {
    renderCard(opportunity())
    expect(screen.queryByText('How to apply')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show description' })).toBeInTheDocument()
  })
})

describe('OpportunityCard for a LinkedIn post', () => {
  it('shows the author, headline, contact and a post link', () => {
    renderCard(opportunity(POST))
    const card = screen.getByRole('article', { name: 'Backend Engineer' })
    expect(within(card).getByText('LinkedIn Posts')).toBeInTheDocument()
    const author = within(card).getByRole('link', { name: 'Jane Doe' })
    expect(author).toHaveAttribute('href', 'https://www.linkedin.com/in/jane')
    expect(author).toHaveAttribute('target', '_blank')
    expect(author.getAttribute('rel')).toBe('noopener noreferrer')
    expect(within(card).getByText('Tech Recruiter at Acme')).toBeInTheDocument()
    const mail = within(card).getByRole('link', { name: 'Email: jobs@acme.io' })
    expect(mail).toHaveAttribute('href', 'mailto:jobs@acme.io')
    const post = within(card).getByRole('link', { name: /View post on LinkedIn: Backend Engineer/ })
    expect(post).toHaveAttribute('href', POST.url)
    expect(post).toHaveAttribute('target', '_blank')
    expect(post.getAttribute('rel')).toBe('noopener noreferrer')
  })

  it('falls back to the first line of the post when it has no title', () => {
    renderCard(opportunity({ ...POST, title: '' }))
    expect(screen.getByRole('article', { name: 'We are hiring a backend engineer.' })).toBeInTheDocument()
  })

  it('shows the contact by channel, and nothing when it cannot be trusted', () => {
    const { unmount } = renderCard(opportunity({ ...POST, contact_channel: 'dm', contact_value: '' }))
    expect(screen.getByText('Message the author (DM)')).toBeInTheDocument()
    unmount()
    const link = renderCard(opportunity({ ...POST, contact_channel: 'link', contact_value: 'https://acme.io/apply' }))
    expect(screen.getByRole('link', { name: 'Link' })).toHaveAttribute('href', 'https://acme.io/apply')
    link.unmount()
    const form = renderCard(opportunity({ ...POST, contact_channel: 'form', contact_value: 'https://forms.example/x' }))
    expect(screen.getByRole('link', { name: 'Form' })).toHaveAttribute('href', 'https://forms.example/x')
    form.unmount()
    const unsafe = renderCard(opportunity({ ...POST, contact_channel: 'link', contact_value: 'javascript:alert(1)' }))
    expect(screen.queryByText('Link')).not.toBeInTheDocument()
    expect(screen.queryByText(/javascript/)).not.toBeInTheDocument()
    unsafe.unmount()
    const badMail = renderCard(opportunity({ ...POST, contact_channel: 'email', contact_value: 'a@b.io?bcc=evil@x.io' }))
    expect(screen.queryByRole('link', { name: /Email/ })).not.toBeInTheDocument()
    badMail.unmount()
    renderCard(opportunity({ ...POST, contact_channel: 'unknown', contact_value: 'x' }))
    expect(screen.queryByText('How to apply')).not.toBeInTheDocument()
  })

  it('does not link an unsafe author URL or post URL, and keeps the name as text', () => {
    renderCard(opportunity({ ...POST, author_url: 'javascript:alert(1)', url: 'data:text/html,x' }))
    expect(screen.getByText('Jane Doe')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Jane Doe' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /View post/ })).not.toBeInTheDocument()
  })

  it('cuts a long post and expands it with a toggle, keeping line breaks', async () => {
    const long = `First line\n${'word '.repeat(150)}END`
    renderCard(opportunity({ ...POST, description: long }))
    const text = screen.getByTestId('post-text')
    expect(text).not.toHaveTextContent('END')
    expect(text).toHaveClass('whitespace-pre-line')
    const toggle = screen.getByRole('button', { name: 'Show more' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await userEvent.setup().click(toggle)
    expect(screen.getByTestId('post-text')).toHaveTextContent('END')
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute('aria-expanded', 'true')
  })

  it('offers no toggle for a short post', () => {
    renderCard(opportunity(POST))
    expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument()
    expect(screen.getByTestId('post-text')).toHaveTextContent('Send your CV.')
  })

  it('renders post text and author as plain text, never as HTML', () => {
    const payload = '<img src=x onerror="window.__pwned=1"><script>window.__pwned=2</script>'
    const { container } = renderCard(
      opportunity({ ...POST, description: `${payload} hiring`, author_name: payload, author_headline: payload, title: payload }),
    )
    expect(container.querySelector('img, script')).toBeNull()
    expect(screen.getByTestId('post-text')).toHaveTextContent(payload)
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined()
  })

  it('still offers the apply action', () => {
    renderCard(opportunity(POST))
    expect(screen.getByRole('button', { name: 'Apply' })).toBeInTheDocument()
  })
})

describe('OpportunityCard English badge', () => {
  it.each(['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const)('names the required level %s as text', (level) => {
    renderCard(opportunity({ english_level: level }))
    const card = screen.getByRole('article')
    expect(within(card).getByText(`English: ${level}`)).toBeInTheDocument()
    expect(within(card).getByText('English requirement')).toHaveClass('sr-only')
  })

  it('says English is required when the level is not stated', () => {
    renderCard(opportunity({ english_level: 'unspecified' }))
    expect(within(screen.getByRole('article')).getByText('English required (level not stated)')).toBeInTheDocument()
  })

  it.each(['none', ''] as const)('shows nothing for %j', (level) => {
    renderCard(opportunity({ english_level: level }))
    const card = screen.getByRole('article')
    expect(within(card).queryByText(/English/)).not.toBeInTheDocument()
  })

  it('also shows it on a LinkedIn post', () => {
    renderCard(opportunity({ ...POST, english_level: 'B2' }))
    expect(screen.getByText('English: B2')).toBeInTheDocument()
  })

  it('is in Spanish when the language is Spanish', async () => {
    await i18n.changeLanguage('es')
    renderCard(opportunity({ english_level: 'B2' }))
    expect(screen.getByText('Inglés: B2')).toBeInTheDocument()
  })
})

describe('OpportunityCard dismissed reason', () => {
  it.each([
    ['english_required', 'Reason: Requires more English than you accept'],
    ['blocked_phrase', 'Reason: Contains a blocked phrase'],
    ['blocked_company', 'Reason: Blocked company'],
    ['no_hiring_signal', 'Reason: No sign that it is hiring'],
    ['not_hiring', 'Reason: Not a hiring post'],
    ['filtered_after_analysis', 'Reason: Filtered out after reading it'],
  ])('translates the code %s', (code, text) => {
    renderCard(opportunity({ status: 'dismissed', dismiss_reason: code }))
    expect(screen.getByText(text)).toBeInTheDocument()
  })

  it('keeps a reason typed by the user as typed', () => {
    renderCard(opportunity({ status: 'dismissed', dismiss_reason: 'Too far away' }))
    expect(screen.getByText('Reason: Too far away')).toBeInTheDocument()
  })

  it('shows the dismissal category, with or without a note', () => {
    renderCard(opportunity({ status: 'dismissed', dismiss_category: 'location', dismiss_reason: '' }))
    expect(screen.getByText('Category: Location')).toBeInTheDocument()
  })

  it('shows no category on a row that is not dismissed', () => {
    renderCard(opportunity({ status: 'new', dismiss_category: '' }))
    expect(screen.queryByText(/^Category:/)).not.toBeInTheDocument()
  })
})

describe('OpportunityCard dismissed by a rule', () => {
  const byRule = (extra: Partial<Opportunity> = {}) =>
    opportunity({ status: 'dismissed', dismiss_reason: 'english_required', english_level: 'B2', rule_evidence: 'Inglés B2+ conversacional', ...extra })

  it('shows the rule, the level and the evidence the posting gave', () => {
    renderCard(byRule())
    expect(screen.getByText('Dismissed by rule: English required (B2) - “Inglés B2+ conversacional”')).toBeInTheDocument()
    expect(screen.queryByText(/^Reason:/)).not.toBeInTheDocument()
  })

  it('is in Spanish when the language is Spanish', async () => {
    await i18n.changeLanguage('es')
    renderCard(byRule({ dismiss_reason: 'blocked_company', rule_evidence: 'Northwind Labs S.A.' }))
    expect(screen.getByText('Descartada por regla: Empresa bloqueada - “Northwind Labs S.A.”')).toBeInTheDocument()
  })

  it('renders the evidence as plain text, never as markup', () => {
    const { container } = renderCard(byRule({ rule_evidence: '<img src=x onerror=alert(1)> <b>B2</b>' }))
    expect(screen.getByText(/<img src=x onerror=alert\(1\)> <b>B2<\/b>/)).toBeInTheDocument()
    expect(container.querySelector('img, b')).toBeNull()
  })

  it('keeps the plain reason when there is no evidence (older rows) or the reason is not a rule', () => {
    renderCard(byRule({ rule_evidence: '' }))
    expect(screen.getByText('Reason: Requires more English than you accept')).toBeInTheDocument()
  })

  it('does not show it on a row that is not dismissed', () => {
    renderCard(opportunity({ status: 'new', rule_evidence: 'Inglés B2' }))
    expect(screen.queryByText(/Dismissed by rule/)).not.toBeInTheDocument()
  })
})

describe('the preference filters that dismissed a row', () => {
  const filtered = (extra: Partial<Opportunity> = {}) =>
    opportunity({
      status: 'dismissed',
      dismiss_reason: 'filtered_after_analysis',
      dismiss_category: 'work_mode',
      dismiss_filters: [
        { filter: 'work_mode', expected: ['remote'], found: 'onsite' },
        { filter: 'seniority', expected: ['senior'], found: 'junior' },
      ],
      ...extra,
    })

  it('lists every failed filter with what the posting had, on the card', () => {
    renderCard(filtered())
    expect(screen.getByText('Fails: work mode (on-site), seniority (junior)')).toBeInTheDocument()
  })

  it('is in Spanish when the language is Spanish', async () => {
    await i18n.changeLanguage('es')
    renderCard(filtered({ dismiss_filters: [{ filter: 'work_mode', expected: ['remote'], found: 'onsite' }] }))
    expect(screen.getByText('No cumple: modalidad (presencial)')).toBeInTheDocument()
  })

  it('marks a failure under a past preference on the card', async () => {
    await i18n.changeLanguage('es')
    renderCard(filtered({ dismiss_filters: [{ filter: 'work_mode', expected: ['remote'], found: 'hybrid', historical: true }] }))
    expect(screen.getByText('No cumple: modalidad (híbrido) (preferencia anterior)')).toBeInTheDocument()
  })

  it('shows nothing when no filter failed, or the row is not dismissed', () => {
    renderCard(opportunity({ status: 'dismissed', dismiss_reason: 'english_required', dismiss_filters: [] }))
    expect(screen.queryByText(/^Fails:/)).not.toBeInTheDocument()
  })

  it('shows them in the grid too', () => {
    vi.stubGlobal('fetch', vi.fn())
    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <MemoryRouter>
          <OpportunityGrid items={[filtered(), opportunity({ id: 2 })]} ordering="-score" onSort={() => {}} onApplied={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(screen.getAllByText(/^Fails:/)).toHaveLength(1)
    expect(screen.getByText('Fails: work mode (on-site), seniority (junior)')).toBeInTheDocument()
  })
})
