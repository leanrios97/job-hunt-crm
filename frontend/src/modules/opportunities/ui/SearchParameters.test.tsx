import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from '../../../shared/feedback/Toaster'
import { jsonResponse } from '../../../test/fixtures'
import { makeEffective, makeFetchRun, makePreferences } from '../../../test/opportunityFixtures'
import { createTestQueryClient } from '../../../test/render'
import { opportunityKeys } from '../keys'
import { available, type EffectivePreferences, type RulesApplyResult, type RulesPreview, type SearchPreferences } from '../model/types'
import { SearchParameters } from './SearchParameters'
import { chooseOption, optionLabels } from '../../../test/select'

interface Options {
  prefs?: SearchPreferences
  effective?: EffectivePreferences
  put?: (body: Record<string, unknown>) => Response | Promise<Response>
  preview?: (body: Record<string, unknown>) => Response | Promise<Response>
  apply?: (body: Record<string, unknown>) => Response
  undo?: () => Response
  effectiveStatus?: number
}

const PREVIEW: RulesPreview = {
  affected: 3,
  by_rule: { english_required: 2, blocked_company: 1 },
  by_source: { linkedin: 2, getonboard: 1 },
  by_kind: { job: 3 },
  samples: [
    { id: 1, title: 'Senior Python Developer', source: 'linkedin', kind: 'job', rule: 'english_required', evidence: 'Inglés B2+ conversacional' },
    { id: 2, title: 'Backend Engineer', source: 'getonboard', kind: 'job', rule: 'blocked_company', evidence: '<b>Northwind Labs</b>' },
  ],
  scanned: 120,
  truncated: false,
}

function setup(options: Options = {}) {
  const calls: { url: string; method: string; body: Record<string, unknown> | undefined }[] = []
  const prefs = options.prefs ?? makePreferences()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input)
      const method = init.method ?? 'GET'
      const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined
      calls.push({ url, method, body })
      if (url.endsWith('/preferences/effective/')) return options.effectiveStatus ? jsonResponse({ detail: 'boom' }, options.effectiveStatus) : jsonResponse(options.effective ?? makeEffective())
      if (url.endsWith('/preferences/') && method === 'PUT') return options.put ? options.put(body!) : jsonResponse({ ...prefs, ...body })
      if (url.endsWith('/preferences/')) return jsonResponse(prefs)
      if (url.endsWith('/rules/preview/')) return options.preview ? options.preview(body!) : jsonResponse(PREVIEW)
      if (url.endsWith('/rules/apply/')) {
        const applied: RulesApplyResult = { dismissed: 3, by_rule: PREVIEW.by_rule, by_source: PREVIEW.by_source, by_kind: PREVIEW.by_kind, scanned: 120, truncated: false }
        return options.apply ? options.apply(body!) : jsonResponse(applied)
      }
      if (url.endsWith('/rules/undo/')) return options.undo ? options.undo() : jsonResponse({ restored: 4, by_rule: { english_required: 4 } })
      return jsonResponse({})
    }),
  )
  const qc = createTestQueryClient()
  const onSaved = vi.fn()
  render(
    <QueryClientProvider client={qc}>
      <SearchParameters onSaved={onSaved} />
      <Toaster />
    </QueryClientProvider>,
  )
  return { calls, qc, onSaved, user: userEvent.setup() }
}

afterEach(() => vi.unstubAllGlobals())

const section = (name: string) => screen.getByRole('region', { name })
const loaded = () => screen.findByRole('region', { name: 'What I search' })
const saveButton = () => screen.getByRole('button', { name: 'Save preferences' })
const puts = (calls: { method: string; url: string; body?: unknown }[]) => calls.filter((c) => c.method === 'PUT').map((c) => c.body as Record<string, unknown>)

describe('SearchParameters layout', () => {
  it('renders the five sections', async () => {
    setup()
    await loaded()
    for (const name of ['What I search', 'What I accept', 'What I reject', 'Fine tuning', 'Current limits and budget']) {
      expect(section(name)).toBeInTheDocument()
    }
  })

  it('shows the queries that will actually be sent, from the effective values', async () => {
    setup({
      effective: makeEffective({
        search: {
          ...makeEffective().search,
          post_queries: { saved: [], effective: ['hiring python remote', 'busco dev python'], derived: true, skipped_invalid: ['x'.repeat(3)] },
        },
      }),
    })
    const block = await screen.findByRole('group', { name: 'Queries that will actually be sent' })
    expect(within(block).getByText('hiring python remote')).toBeInTheDocument()
    expect(within(block).getByText('busco dev python')).toBeInTheDocument()
    expect(within(block).getByText(/built automatically from your keywords/)).toBeInTheDocument()
    expect(within(block).getByText('Skipped as invalid:')).toBeInTheDocument()
    expect(within(block).getByText('xxx')).toBeInTheDocument()
  })

  it('says so when no query will be sent', async () => {
    setup({ effective: makeEffective({ search: { ...makeEffective().search, post_queries: { saved: ['x'], effective: [], derived: false, skipped_invalid: [] } } }) })
    const block = await screen.findByRole('group', { name: 'Queries that will actually be sent' })
    expect(within(block).getByText('No queries will be sent.')).toBeInTheDocument()
  })

  it('marks what is editable and what the server protects', async () => {
    setup()
    await loaded()
    expect(within(section('What I accept')).getAllByText('Editable').length).toBeGreaterThan(0)
    expect(within(section('Current limits and budget')).getAllByText('Set by the server').length).toBeGreaterThan(0)
    expect(within(section('Current limits and budget')).queryByRole('textbox')).not.toBeInTheDocument()
    expect(within(section('Current limits and budget')).queryByRole('spinbutton')).not.toBeInTheDocument()
  })

  it('keeps the form usable when the effective values fail to load', async () => {
    setup({ effectiveStatus: 500 })
    await loaded()
    expect(await within(section('Current limits and budget')).findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: 'Maximum age of postings (days)' })).toBeInTheDocument()
    expect(saveButton()).toBeInTheDocument()
  })
})

describe('SearchParameters editing', () => {
  it('lists the English levels with clear labels and the CEFR hint', async () => {
    setup()
    await loaded()
    const select = screen.getByRole('combobox', { name: 'Maximum English level you accept' })
    expect(select).toHaveValue('A2')
    expect(await optionLabels(userEvent.setup(), select)).toEqual([
      'Any level (no filter)',
      'No English required',
      'A1',
      'A2',
      'B1',
      'B2',
      'C1',
      'C2',
    ])
    expect(screen.getByText(/CEFR scale/)).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Allow' })).toBeChecked()
  })

  it('shows the unsaved indicator only while something differs, and Discard restores the saved values', async () => {
    const { user } = setup()
    await loaded()
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Discard changes' })).toBeDisabled()
    await chooseOption(user, screen.getByRole('combobox', { name: 'Maximum English level you accept' }), 'B2')
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Discard changes' }))
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Maximum English level you accept' })).toHaveValue('A2')
  })

  it('saves every field including the new rules and clears the indicator', async () => {
    const { user, calls, onSaved } = setup()
    await loaded()
    await chooseOption(user, screen.getByRole('combobox', { name: 'Maximum English level you accept' }), 'none')
    await user.click(screen.getByRole('radio', { name: 'Reject' }))
    await user.click(saveButton())
    await waitFor(() => expect(puts(calls)).toHaveLength(1))
    expect(puts(calls)[0]).toMatchObject({
      keywords: ['python'],
      max_english_level: 'none',
      english_unspecified: 'reject',
      blocked_phrases: [],
      blocked_companies: [],
      max_age_days: null,
      jobs_limit_per_keyword: 40,
    })
    expect(puts(calls)[0]).not.toHaveProperty('geography_options')
    expect(puts(calls)[0]).not.toHaveProperty('english_level_options')
    await waitFor(() => expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument())
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('adds blocked phrases with a counter, rejects short entries and removes chips', async () => {
    const { user, calls } = setup()
    await loaded()
    const group = screen.getByRole('group', { name: 'Blocked phrases' })
    expect(within(group).getByText('0 of 50 entries')).toBeInTheDocument()
    const input = within(group).getByRole('textbox', { name: 'Blocked phrases' })
    await user.type(input, 'English B2{Enter}')
    await user.type(input, 'x{Enter}')
    expect(within(group).getByText('1 of 50 entries')).toBeInTheDocument()
    expect(within(group).getByText('Each entry must have between 3 and 80 characters.')).toBeInTheDocument()
    await user.clear(input)
    await user.type(input, 'english b2{Enter}')
    expect(within(group).getByText('1 of 50 entries')).toBeInTheDocument()
    await user.type(input, 'Inglés avanzado')
    await user.click(within(group).getByRole('button', { name: 'Add phrase' }))
    expect(within(group).getByText('2 of 50 entries')).toBeInTheDocument()
    await user.click(within(group).getByRole('button', { name: 'Remove English B2' }))
    expect(within(group).getByText('1 of 50 entries')).toBeInTheDocument()
    await user.click(saveButton())
    await waitFor(() => expect(puts(calls)).toHaveLength(1))
    expect(puts(calls)[0]).toMatchObject({ blocked_phrases: ['Inglés avanzado'] })
  })

  it('adds blocked companies independently of the phrases', async () => {
    const { user, calls } = setup()
    await loaded()
    const group = screen.getByRole('group', { name: 'Blocked companies' })
    await user.type(within(group).getByRole('textbox', { name: 'Blocked companies' }), 'Acme{Enter}')
    expect(within(group).getByText('1 of 50 entries')).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: 'Blocked phrases' })).getByText('0 of 50 entries')).toBeInTheDocument()
    await user.click(saveButton())
    await waitFor(() => expect(puts(calls)).toHaveLength(1))
    expect(puts(calls)[0]).toMatchObject({ blocked_companies: ['Acme'], blocked_phrases: [] })
  })

  it('explains how entries are matched', async () => {
    setup()
    await loaded()
    expect(screen.getAllByText(/ignores case and accents/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/whole words/).length).toBeGreaterThan(0)
  })

  it('renders the API validation errors inline next to each field', async () => {
    const { user } = setup({
      put: () =>
        jsonResponse(
          {
            blocked_phrases: ['Each phrase must have between 2 and 80 characters.'],
            max_english_level: ['"Z9" is not a valid choice.'],
            max_age_days: ['Ensure this value is less than or equal to 31.'],
          },
          400,
        ),
    })
    await loaded()
    await user.click(screen.getByRole('radio', { name: 'Reject' }))
    await user.click(saveButton())
    expect(await screen.findByText('Each phrase must have between 2 and 80 characters.')).toBeInTheDocument()
    expect(screen.getByText('"Z9" is not a valid choice.')).toBeInTheDocument()
    expect(screen.getByText('Ensure this value is less than or equal to 31.')).toBeInTheDocument()
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
  })
})

describe('SearchParameters fine tuning', () => {
  it('shows value in force, badge, range and default for every tunable', async () => {
    setup()
    await loaded()
    const tuning = section('Fine tuning')
    const jobs = within(tuning).getByRole('group', { name: 'LinkedIn jobs per keyword' })
    expect(within(jobs).getByText('Custom')).toBeInTheDocument()
    expect(within(jobs).getByText('In force now: 40')).toBeInTheDocument()
    expect(within(jobs).getByText('Allowed: 1 to 100')).toBeInTheDocument()
    expect(within(jobs).getByText('Default: 25')).toBeInTheDocument()
    expect(within(jobs).getByText(/billed by Apify/)).toBeInTheDocument()
    const age = within(tuning).getByRole('group', { name: 'Maximum age of postings (days)' })
    expect(within(age).getByText('Default')).toBeInTheDocument()
    expect(within(age).queryByRole('button', { name: /Reset/ })).not.toBeInTheDocument()
    expect(within(tuning).getAllByRole('spinbutton')).toHaveLength(5)
    expect(within(tuning).getByRole('spinbutton', { name: 'LinkedIn jobs per keyword' })).toHaveValue(40)
  })

  it('Reset to default sends null on save', async () => {
    const { user, calls } = setup()
    await loaded()
    await user.click(screen.getByRole('button', { name: 'Reset LinkedIn jobs per keyword to default' }))
    expect(screen.getByRole('spinbutton', { name: 'LinkedIn jobs per keyword' })).toHaveValue(null)
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
    await user.click(saveButton())
    await waitFor(() => expect(puts(calls)).toHaveLength(1))
    expect(puts(calls)[0]).toMatchObject({ jobs_limit_per_keyword: null, max_age_days: null })
  })

  it('sends a typed override as a number', async () => {
    const { user, calls } = setup()
    await loaded()
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Maximum age of postings (days)' }), { target: { value: '14' } })
    await user.click(saveButton())
    await waitFor(() => expect(puts(calls)).toHaveLength(1))
    expect(puts(calls)[0]).toMatchObject({ max_age_days: 14 })
  })

  it('blocks saving a value outside the allowed range', async () => {
    const { user, calls } = setup()
    await loaded()
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Maximum age of postings (days)' }), { target: { value: '99' } })
    expect(screen.getByText('Enter a whole number between 1 and 31, or reset it.')).toBeInTheDocument()
    await user.click(saveButton())
    expect(puts(calls)).toHaveLength(0)
  })
})

describe('SearchParameters limits and budget (read-only)', () => {
  it('shows spend against budget as an accessible progress bar with text', async () => {
    setup()
    await loaded()
    const limits = section('Current limits and budget')
    const bar = within(limits).getByRole('progressbar', { name: 'Apify spend this month' })
    expect(bar).toHaveAttribute('aria-valuenow', '1.25')
    expect(bar).toHaveAttribute('aria-valuemax', '5')
    expect(within(limits).getByText(/1\.25.* of .*5\.00.* spent/)).toBeInTheDocument()
    expect(within(limits).getByRole('progressbar', { name: 'AI spend today' })).toHaveAttribute('aria-valuenow', '0.1')
    expect(within(limits).getByText('LinkedIn Jobs: 120 of 1000')).toBeInTheDocument()
    expect(within(limits).getByText('Automatic search every 24 hours')).toBeInTheDocument()
    expect(within(limits).getByText('Wait between manual LinkedIn searches: 30 minutes')).toBeInTheDocument()
  })

  it('shows each source status', async () => {
    setup()
    await loaded()
    const sources = within(section('Current limits and budget')).getByRole('group', { name: 'Status per source' })
    expect(within(sources).getByText('Get on Board')).toBeInTheDocument()
    expect(within(sources).getByText('Due now')).toBeInTheDocument()
    expect(within(sources).getByText(/Last search: .* · 4 new/)).toBeInTheDocument()
    expect(within(sources).getAllByText('Disabled')).toHaveLength(1)
    expect(within(sources).getAllByText('Never run')).toHaveLength(2)
  })

  it('shows credentials only as configured or missing, never a value', async () => {
    const effective = makeEffective()
    // A leak in the payload must not reach the page: the component renders booleans only.
    Object.assign(effective.credentials, { apify_token: 'apify_api_SECRET123', anthropic_key: 'sk-ant-SECRET456' })
    setup({ effective })
    await loaded()
    const credentials = within(section('Current limits and budget')).getByRole('group', { name: 'Credentials' })
    expect(within(credentials).getByText('Apify token')).toBeInTheDocument()
    expect(within(credentials).getByText('Configured')).toBeInTheDocument()
    expect(within(credentials).getByText('Missing')).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/SECRET/)
  })
})

describe('SearchParameters rules preview', () => {
  const previewButton = () => screen.getByRole('button', { name: 'Preview effect' })

  async function typeBlocked(user: ReturnType<typeof userEvent.setup>, label: string, text: string) {
    await user.type(within(screen.getByRole('group', { name: label })).getByRole('textbox', { name: label }), `${text}{Enter}`)
  }

  it('sends the current unsaved rule fields and nothing else', async () => {
    const { user, calls } = setup()
    await loaded()
    await chooseOption(user, screen.getByRole('combobox', { name: 'Maximum English level you accept' }), 'B1')
    await user.click(screen.getByRole('radio', { name: 'Reject' }))
    await typeBlocked(user, 'Blocked phrases', 'English B2')
    await typeBlocked(user, 'Blocked companies', 'Acme')
    await user.click(previewButton())
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/rules/preview/'))).toBe(true))
    const call = calls.find((c) => c.url.endsWith('/rules/preview/'))!
    expect(call.method).toBe('POST')
    expect(call.body).toEqual({ max_english_level: 'B1', english_unspecified: 'reject', blocked_phrases: ['English B2'], blocked_companies: ['Acme'] })
    expect(puts(calls)).toHaveLength(0)
  })

  it('shows the total, the breakdowns and the sample table', async () => {
    const { user } = setup()
    await loaded()
    await user.click(previewButton())
    expect(await screen.findByText('3 of 120 new items would be dismissed')).toBeInTheDocument()
    const result = screen.getByRole('group', { name: 'Preview effect' })
    expect(within(result).getByText('English level: 2')).toBeInTheDocument()
    expect(within(result).getByText('Blocked company: 1')).toBeInTheDocument()
    expect(within(result).getByText('LinkedIn Jobs: 2')).toBeInTheDocument()
    expect(within(result).getByText('Get on Board: 1')).toBeInTheDocument()
    expect(within(result).getByText('Jobs: 3')).toBeInTheDocument()
    const table = within(result).getByRole('table', { name: 'Examples of matching items (up to 20)' })
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Title', 'Source', 'Rule', 'Evidence'])
    const rows = within(table).getAllByRole('row')
    expect(within(rows[1]).getByText('Senior Python Developer')).toBeInTheDocument()
    expect(within(rows[1]).getByText('LinkedIn Jobs')).toBeInTheDocument()
    expect(within(rows[1]).getByText('English level')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Inglés B2+ conversacional')).toBeInTheDocument()
    // The evidence is the posting's own text: shown as text, never as markup.
    expect(within(rows[2]).getByText('<b>Northwind Labs</b>')).toBeInTheDocument()
    expect(table.querySelector('b')).toBeNull()
    expect(within(result).queryByText(/Only the newest/)).not.toBeInTheDocument()
  })

  it('warns when the scan was truncated', async () => {
    const { user } = setup({ preview: () => jsonResponse({ ...PREVIEW, scanned: 5000, truncated: true }) })
    await loaded()
    await user.click(previewButton())
    expect(await screen.findByText('Only the newest 5000 new items were checked. Older ones were not scanned.')).toBeInTheDocument()
  })

  it('shows a loading state while it runs', async () => {
    let release: (r: Response) => void = () => undefined
    const { user } = setup({ preview: () => new Promise<Response>((resolve) => (release = resolve)) })
    await loaded()
    await user.click(previewButton())
    expect(await screen.findByRole('button', { name: 'Calculating…' })).toBeDisabled()
    release(jsonResponse(PREVIEW))
    expect(await screen.findByText('3 of 120 new items would be dismissed')).toBeInTheDocument()
  })

  it('shows the error without losing the form', async () => {
    const { user } = setup({ preview: () => jsonResponse({ blocked_phrases: ['Each phrase must have between 2 and 80 characters.'] }, 400) })
    await loaded()
    await user.click(previewButton())
    const group = screen.getByRole('group', { name: 'Preview effect' })
    expect(await within(group).findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByText(/new items would be dismissed/)).not.toBeInTheDocument()
  })

  it('clears a stale result when a rule field changes', async () => {
    const { user } = setup()
    await loaded()
    await user.click(previewButton())
    expect(await screen.findByText('3 of 120 new items would be dismissed')).toBeInTheDocument()
    await chooseOption(user, screen.getByRole('combobox', { name: 'Maximum English level you accept' }), 'C1')
    expect(screen.queryByText('3 of 120 new items would be dismissed')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Dismiss matching now' })).toBeDisabled()
  })

  it('keeps the result when an unrelated field changes', async () => {
    const { user } = setup()
    await loaded()
    await user.click(previewButton())
    expect(await screen.findByText('3 of 120 new items would be dismissed')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Maximum age of postings (days)' }), { target: { value: '14' } })
    expect(screen.getByText('3 of 120 new items would be dismissed')).toBeInTheDocument()
  })

  it('does not dismiss when nothing matches', async () => {
    const { user } = setup({ preview: () => jsonResponse({ ...PREVIEW, affected: 0, by_rule: {}, by_source: {}, by_kind: {}, samples: [] }) })
    await loaded()
    await user.click(previewButton())
    expect(await screen.findByText('0 of 120 new items would be dismissed')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Dismiss matching now' })).toBeDisabled()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })
})

describe('SearchParameters dismiss matching now', () => {
  async function previewed() {
    const ctx = setup()
    await loaded()
    await chooseOption(ctx.user, screen.getByRole('combobox', { name: 'Maximum English level you accept' }), 'A1')
    await ctx.user.click(screen.getByRole('button', { name: 'Preview effect' }))
    await screen.findByText('3 of 120 new items would be dismissed')
    return ctx
  }

  it('is disabled before any preview', async () => {
    setup()
    await loaded()
    expect(screen.getByRole('button', { name: 'Dismiss matching now' })).toBeDisabled()
  })

  it('explains how it differs from saving', async () => {
    setup()
    await loaded()
    expect(screen.getByText(/does not dismiss anything that is already in your inbox/)).toBeInTheDocument()
    expect(screen.getByText(/It does not save these rules/)).toBeInTheDocument()
  })

  it('asks for confirmation stating the count and that it is reversible, and cancel does nothing', async () => {
    const { user, calls } = await previewed()
    await user.click(screen.getByRole('button', { name: 'Dismiss matching now' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Dismiss matching items?' })
    expect(within(dialog).getByText('3 new items will be dismissed. You can restore them from the Dismissed tab.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(calls.some((c) => c.url.endsWith('/rules/apply/'))).toBe(false)
  })

  it('applies the candidate, reports the result, refreshes the inbox and keeps the preferences untouched', async () => {
    const { user, calls, qc } = await previewed()
    qc.setQueryData(opportunityKeys.list({ status: 'new' }), { count: 3, results: [] })
    qc.setQueryData(opportunityKeys.summary(), { counts: {} })
    await user.click(screen.getByRole('button', { name: 'Dismiss matching now' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Dismiss now' }))
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/rules/apply/'))).toBe(true))
    const call = calls.find((c) => c.url.endsWith('/rules/apply/'))!
    expect(call.method).toBe('POST')
    // The apply carries the number the preview announced: the server refuses it if the inbox changed since.
    expect(call.body).toEqual({ max_english_level: 'A1', english_unspecified: 'allow', blocked_phrases: [], blocked_companies: [], confirm_count: 3 })
    expect((await screen.findAllByText('3 items dismissed. You can restore them from the Dismissed tab.')).length).toBeGreaterThan(0)
    expect(qc.getQueryState(opportunityKeys.list({ status: 'new' }))?.isInvalidated).toBe(true)
    expect(qc.getQueryState(opportunityKeys.summary())?.isInvalidated).toBe(true)
    expect(puts(calls)).toHaveLength(0)
    // The preview is outdated once the rows were dismissed.
    expect(screen.queryByText('3 of 120 new items would be dismissed')).not.toBeInTheDocument()
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
  })

  it('keeps the dialog open and toasts when the API fails', async () => {
    const ctx = setup({ apply: () => jsonResponse({ detail: 'Server exploded' }, 500) })
    await loaded()
    await ctx.user.click(screen.getByRole('button', { name: 'Preview effect' }))
    await screen.findByText('3 of 120 new items would be dismissed')
    await ctx.user.click(screen.getByRole('button', { name: 'Dismiss matching now' }))
    await ctx.user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Dismiss now' }))
    expect(await screen.findByText('Server exploded')).toBeInTheDocument()
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
  })
})

const UNAVAILABLE = 'This information is not available right now. Standard values are shown where needed.'
const phrasesInput = () => within(screen.getByRole('group', { name: 'Blocked phrases' })).getByRole('textbox', { name: 'Blocked phrases' })

describe('SearchParameters keywords', () => {
  it('lists the keywords as removable chips like the other lists', async () => {
    const { user } = setup()
    await loaded()
    const group = screen.getByRole('group', { name: 'Keywords' })
    expect(within(group).getByText('python')).toBeInTheDocument()
    await user.click(within(group).getByRole('button', { name: 'Remove python' }))
    expect(within(group).queryByText('python')).not.toBeInTheDocument()
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
  })

  it('commits the typed keyword on Save', async () => {
    const { user, calls } = setup()
    await loaded()
    await user.type(within(screen.getByRole('group', { name: 'Keywords' })).getByRole('textbox', { name: 'Keywords' }), 'django, react')
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
    await user.click(saveButton())
    await waitFor(() => expect(puts(calls)).toHaveLength(1))
    expect(puts(calls)[0]).toMatchObject({ keywords: ['python', 'django', 'react'] })
  })
})

describe('SearchParameters typed text and saves in flight', () => {
  it('counts typed-but-not-added entries as unsaved and commits them on Save', async () => {
    const { user, calls } = setup()
    await loaded()
    await user.type(phrasesInput(), 'Inglés avanzado')
    await user.type(within(screen.getByRole('group', { name: 'Blocked companies' })).getByRole('textbox', { name: 'Blocked companies' }), 'Acme')
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
    await user.click(saveButton())
    await waitFor(() => expect(puts(calls)).toHaveLength(1))
    expect(puts(calls)[0]).toMatchObject({ blocked_phrases: ['Inglés avanzado'], blocked_companies: ['Acme'] })
    await waitFor(() => expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument())
    expect(phrasesInput()).toHaveValue('')
  })

  it('blocks Save with an inline hint when the typed text is not a valid entry', async () => {
    const { user, calls } = setup()
    await loaded()
    await user.type(phrasesInput(), 'ab')
    await user.click(saveButton())
    expect(within(screen.getByRole('group', { name: 'Blocked phrases' })).getByText('Each entry must have between 3 and 80 characters.')).toBeInTheDocument()
    expect(puts(calls)).toHaveLength(0)
  })

  it('does not let the Save response overwrite what was edited while it was in flight', async () => {
    let release: () => void = () => undefined
    const { user } = setup({
      put: (body) => new Promise<Response>((resolve) => (release = () => resolve(jsonResponse({ ...makePreferences(), ...body })))),
    })
    await loaded()
    const level = () => screen.getByRole('combobox', { name: 'Maximum English level you accept' })
    await chooseOption(user, level(), 'B1')
    await user.click(saveButton())
    await screen.findByRole('button', { name: 'Saving…' })
    await chooseOption(user, level(), 'C1')
    release()
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Saving…' })).not.toBeInTheDocument())
    expect(level()).toHaveValue('C1')
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
  })
})

describe('SearchParameters rule limits and unavailable blocks', () => {
  it('validates entries with the limits the server sends', async () => {
    const effective = makeEffective({ rules_limits: { ...makeEffective().rules_limits, blocked_min_phrase_chars: 5, blocked_max_chars: 12 } as never })
    const { user } = setup({ effective })
    await loaded()
    await user.type(phrasesInput(), 'abcd{Enter}')
    expect(await screen.findByText('Each entry must have between 5 and 12 characters.')).toBeInTheDocument()
  })

  it('keeps the static limits and ranges and says so when blocks are unavailable', async () => {
    const unavailable = { error: 'unavailable' } as const
    const { user } = setup({ effective: makeEffective({ rules_limits: unavailable, tunables: unavailable, limits: unavailable, sources: unavailable }) })
    await loaded()
    await user.type(phrasesInput(), 'ab{Enter}')
    expect(await screen.findByText('Each entry must have between 3 and 80 characters.')).toBeInTheDocument()
    const age = within(section('Fine tuning')).getByRole('group', { name: 'Maximum age of postings (days)' })
    expect(within(age).getByText('Allowed: 1 to 31')).toBeInTheDocument()
    expect(within(section('Fine tuning')).getByText(UNAVAILABLE)).toBeInTheDocument()
    expect(within(section('Current limits and budget')).getAllByText(UNAVAILABLE).length).toBeGreaterThan(0)
    expect(saveButton()).toBeInTheDocument()
  })

  it('does not show the restore button when the rules block is unavailable', async () => {
    setup({ effective: makeEffective({ rules: { error: 'unavailable' } }) })
    await loaded()
    expect(screen.queryByRole('button', { name: /dismissed by rules/ })).not.toBeInTheDocument()
  })
})

describe('SearchParameters limits status', () => {
  it('shows what the rules rejected in the last run and the estimated cost', async () => {
    const effective = makeEffective()
    available(effective.sources)!.linkedin.last_run = makeFetchRun({ rejected_by_rule: { english_required: 2, blocked_company: 1 } })
    setup({ effective })
    await loaded()
    const limits = section('Current limits and budget')
    const sources = within(limits).getByRole('group', { name: 'Status per source' })
    expect(within(sources).getByText('Rejected by your rules: English level 2, Blocked company 1')).toBeInTheDocument()
    expect(within(sources).getByText(/Estimated cost: .*0\.02.* per run, about .*0\.60.* per month at one run a day/)).toBeInTheDocument()
    expect(within(limits).getByText(/Estimated at one run a day: about .*1\.80.* per month/)).toBeInTheDocument()
  })
})

describe('SearchParameters dismiss matching now: refusals and the banner', () => {
  async function previewedAndConfirmed(options: Options = {}) {
    const ctx = setup(options)
    await loaded()
    await ctx.user.click(screen.getByRole('button', { name: 'Preview effect' }))
    await screen.findByText('3 of 120 new items would be dismissed')
    await ctx.user.click(screen.getByRole('button', { name: 'Dismiss matching now' }))
    await ctx.user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Dismiss now' }))
    return ctx
  }

  it('clears the "dismissed" banner when the rules are edited again', async () => {
    const { user } = await previewedAndConfirmed()
    expect((await screen.findAllByText('3 items dismissed. You can restore them from the Dismissed tab.')).length).toBeGreaterThan(0)
    await chooseOption(user, screen.getByRole('combobox', { name: 'Maximum English level you accept' }), 'B2')
    expect(within(screen.getByRole('group', { name: 'Preview effect' })).queryByText(/items dismissed/)).not.toBeInTheDocument()
  })

  it('says the inbox changed when the server refuses a stale preview, and drops the preview', async () => {
    await previewedAndConfirmed({ apply: () => jsonResponse({ detail: 'The inbox changed since the preview.', code: 'preview_changed', affected: 5 }, 409) })
    expect(await screen.findByText('The inbox changed since the preview. Run the preview again before dismissing.')).toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.queryByText('3 of 120 new items would be dismissed')).not.toBeInTheDocument()
  })

  it('says the database is busy and keeps the dialog so it can be retried', async () => {
    await previewedAndConfirmed({ apply: () => jsonResponse({ detail: 'The database is busy.', code: 'busy' }, 409) })
    expect(await screen.findByText('The database is busy. Try again in a moment.')).toBeInTheDocument()
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
  })
})

describe('SearchParameters restore rows dismissed by rules', () => {
  const withDismissed = (count: number) => makeEffective({ rules: { ...makeEffective().rules, rule_dismissed_count: count } as never })
  const restoreButton = (count: number) => screen.getByRole('button', { name: `Restore ${count} items dismissed by rules` })

  it('is hidden when no row was dismissed by the rules', async () => {
    setup()
    await loaded()
    expect(screen.queryByRole('button', { name: /dismissed by rules/ })).not.toBeInTheDocument()
  })

  it('asks for confirmation, calls the undo endpoint and refreshes the inbox', async () => {
    const { user, calls, qc } = setup({ effective: withDismissed(4) })
    await loaded()
    qc.setQueryData(opportunityKeys.summary(), { counts: {} })
    await user.click(await screen.findByRole('button', { name: 'Restore 4 items dismissed by rules' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Restore items dismissed by rules?' })
    expect(within(dialog).getByText(/4 items will go back to New/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Restore' }))
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/rules/undo/') && c.method === 'POST')).toBe(true))
    expect((await screen.findAllByText('4 items restored.')).length).toBeGreaterThan(0)
    expect(qc.getQueryState(opportunityKeys.summary())?.isInvalidated).toBe(true)
  })

  it('does nothing when the confirmation is cancelled', async () => {
    const { user, calls } = setup({ effective: withDismissed(4) })
    await loaded()
    await user.click(await screen.findByRole('button', { name: 'Restore 4 items dismissed by rules' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
    expect(calls.some((c) => c.url.endsWith('/rules/undo/'))).toBe(false)
    expect(restoreButton(4)).toBeInTheDocument()
  })
})
