import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CvVariant } from '../modules/cv'
import { Toaster } from '../shared/feedback/Toaster'
import { jsonResponse } from '../test/fixtures'
import { makeEducation, makeExperience, makeProfile, makeProject, makeSkill } from '../test/profileFixtures'
import { createTestQueryClient } from '../test/render'
import { CvVariantEditorPage } from './CvVariantEditorPage'

const profile = makeProfile({
  summary: 'Master summary',
  experiences: [
    makeExperience({ id: 1, role: 'Lead engineer', company: 'Acme', order: 0 }),
    makeExperience({ id: 2, role: 'Developer', company: 'Globex', order: 1 }),
  ],
  projects: [makeProject({ id: 1, name: 'Job Hunt CRM', tech: 'Django, React, TanStack Query, Tailwind and a very long list of tools' })],
  skills: [makeSkill({ id: 1, name: 'Python' }), makeSkill({ id: 2, name: 'Django', category: 'Backend', order: 1 })],
  education: [makeEducation({ id: 1, degree: 'BSc Computer Science' })],
})

const variant: CvVariant = {
  id: 5,
  name: 'Backend',
  target_role: 'Backend Engineer',
  custom_summary: '',
  experiences: [2],
  skills: [],
  projects: [],
  language: 'en',
  notes: '',
  application_count: 0,
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
}

let fetchMock: ReturnType<typeof vi.fn>
/** Overrides for the next responses, by `METHOD url`. */
let responses: Record<string, () => Response>
let serverVariant: CvVariant

beforeEach(() => {
  responses = {}
  serverVariant = variant
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    const override = responses[`${method} ${url}`]
    if (override) return override()
    if (url === '/api/profile/') return jsonResponse(profile)
    if (url === '/api/cv-variants/5/' && method === 'GET') return jsonResponse(serverVariant)
    return jsonResponse({ ...variant, id: 9, ...JSON.parse(String(init?.body ?? '{}')) }, method === 'POST' ? 201 : 200)
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => vi.unstubAllGlobals())

function renderEditor(path = '/cv-variants/new') {
  const qc = createTestQueryClient()
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/cv-variants/new" element={<CvVariantEditorPage />} />
          <Route path="/cv-variants/:id" element={<CvVariantEditorPage />} />
        </Routes>
      </MemoryRouter>
      <Toaster />
    </QueryClientProvider>,
  )
  return qc
}

const preview = () => screen.getByRole('region', { name: 'CV preview' })
const section = (name: string) => screen.getByRole('group', { name: new RegExp(`^${name}`) })
const savedBody = () => {
  const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST' || init?.method === 'PATCH')
  return call ? JSON.parse(String(call[1]?.body)) : undefined
}

describe('CvVariantEditorPage', () => {
  it('includes every entry by default, says so explicitly, and previews it', async () => {
    renderEditor()
    expect(await within(await screen.findByRole('group', { name: /^Experience/ })).findByRole('radio', { name: 'Include all' })).toBeChecked()
    expect(within(preview()).getByText('Lead engineer')).toBeInTheDocument()
    expect(within(preview()).getByText('Developer')).toBeInTheDocument()
    expect(within(preview()).getByText('BSc Computer Science')).toBeInTheDocument()
    expect(screen.getByText('Education is always included.')).toBeInTheDocument()
  })

  it('previews an unsaved pick live and warns while nothing is picked', async () => {
    const user = userEvent.setup()
    renderEditor()
    await screen.findByRole('group', { name: /^Experience/ })
    await user.click(within(section('Experience')).getByRole('radio', { name: 'Pick specific' }))
    expect(within(section('Experience')).getByText('Nothing picked yet: saving now includes every entry.')).toBeInTheDocument()
    await user.click(within(section('Experience')).getByRole('checkbox', { name: /Lead engineer — Acme/ }))
    expect(within(preview()).getByText('Lead engineer')).toBeInTheDocument()
    expect(within(preview()).queryByText('Developer')).not.toBeInTheDocument()
    expect(within(section('Experience')).queryByText(/Nothing picked yet/)).not.toBeInTheDocument()
  })

  it('filters a section list by search and shows full item text', async () => {
    const user = userEvent.setup()
    renderEditor()
    await screen.findByRole('group', { name: /^Experience/ })
    await user.click(within(section('Experience')).getByRole('radio', { name: 'Pick specific' }))
    await user.type(within(section('Experience')).getByRole('searchbox', { name: 'Search Experience' }), 'glob')
    expect(within(section('Experience')).getAllByRole('checkbox').map((c) => c.closest('label')?.textContent)).toEqual([expect.stringContaining('Developer — Globex')])
    await user.click(within(section('Projects')).getByRole('radio', { name: 'Pick specific' }))
    expect(within(section('Projects')).getByText(/a very long list of tools/)).toBeInTheDocument()
  })

  it('previews the custom summary only when it is not blank', async () => {
    const user = userEvent.setup()
    renderEditor()
    const summary = await screen.findByRole('textbox', { name: 'Custom summary' })
    await user.type(summary, '   ')
    expect(within(preview()).getByText('Master summary')).toBeInTheDocument()
    await user.type(summary, 'Tailored for backend')
    expect(within(preview()).getByText('Tailored for backend')).toBeInTheDocument()
    expect(within(preview()).queryByText('Master summary')).not.toBeInTheDocument()
  })

  it('opens an existing pick in "Pick specific" and saves "Include all" as an empty selection', async () => {
    const user = userEvent.setup()
    renderEditor('/cv-variants/5')
    const experience = await screen.findByRole('group', { name: /^Experience/ })
    expect(within(experience).getByRole('radio', { name: 'Pick specific' })).toBeChecked()
    expect(within(experience).getByRole('checkbox', { name: /Developer — Globex/ })).toBeChecked()
    expect(within(preview()).queryByText('Lead engineer')).not.toBeInTheDocument()
    await user.click(within(experience).getByRole('radio', { name: 'Include all' }))
    await user.click(screen.getByRole('button', { name: 'Save variant' }))
    await waitFor(() => expect(savedBody()).toEqual(expect.objectContaining({ name: 'Backend', experiences: [], skills: [], projects: [] })))
  })

  it('saves the picked ids of a new variant', async () => {
    const user = userEvent.setup()
    renderEditor()
    await user.type(await screen.findByRole('textbox', { name: 'Variant name' }), 'Data')
    await user.click(within(section('Skills')).getByRole('radio', { name: 'Pick specific' }))
    await user.click(within(section('Skills')).getByRole('checkbox', { name: /Django/ }))
    await user.click(screen.getByRole('button', { name: 'Save variant' }))
    await waitFor(() => expect(savedBody()).toEqual(expect.objectContaining({ name: 'Data', skills: [2], experiences: [] })))
  })

  it('moves Delete into the actions menu with an in-app confirmation', async () => {
    const user = userEvent.setup()
    renderEditor('/cv-variants/5')
    await screen.findByRole('group', { name: /^Experience/ })
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    expect(screen.getByRole('alertdialog', { name: 'Delete this variant?' })).toBeInTheDocument()
  })

  it('restores the remembered picks when switching back from Include all, and clears them on demand', async () => {
    const user = userEvent.setup()
    renderEditor('/cv-variants/5')
    const experience = await screen.findByRole('group', { name: /^Experience/ })
    await user.click(within(experience).getByRole('radio', { name: 'Include all' }))
    expect(within(preview()).getByText('Lead engineer')).toBeInTheDocument()
    await user.click(within(experience).getByRole('radio', { name: 'Pick specific' }))
    expect(within(experience).getByRole('checkbox', { name: /Developer — Globex/ })).toBeChecked()
    await user.click(within(experience).getByRole('button', { name: 'Clear selection' }))
    expect(within(experience).getByRole('checkbox', { name: /Developer — Globex/ })).not.toBeChecked()
    expect(within(experience).getByText(/Nothing picked yet/)).toBeInTheDocument()
  })

  it('PATCHes an existing variant with its summary and language', async () => {
    const user = userEvent.setup()
    renderEditor('/cv-variants/5')
    await user.type(await screen.findByRole('textbox', { name: 'Custom summary' }), 'Backend focus')
    await user.click(screen.getByRole('radio', { name: 'Spanish' }))
    await user.click(screen.getByRole('button', { name: 'Save variant' }))
    await waitFor(() => expect(savedBody()).toEqual(expect.objectContaining({ custom_summary: 'Backend focus', language: 'es', experiences: [2] })))
    const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH')
    expect(String(call?.[0])).toBe('/api/cv-variants/5/')
  })

  it('shows validation errors next to their fields', async () => {
    const user = userEvent.setup()
    responses['POST /api/cv-variants/'] = () => jsonResponse({ name: ['This field may not be blank.'] }, 400)
    renderEditor()
    await user.type(await screen.findByRole('textbox', { name: 'Variant name' }), ' ')
    await user.click(screen.getByRole('button', { name: 'Save variant' }))
    expect(await screen.findByText('This field may not be blank.')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Variant name' })).toHaveAccessibleDescription('This field may not be blank.')
  })

  it('keeps unsaved edits when the variant is refetched with a newer version, and warns', async () => {
    const user = userEvent.setup()
    const qc = renderEditor('/cv-variants/5')
    const name = await screen.findByRole('textbox', { name: 'Variant name' })
    await user.clear(name)
    await user.type(name, 'My edit')
    serverVariant = { ...variant, name: 'Changed elsewhere', updated_at: '2026-11-02T00:00:00Z' }
    await qc.invalidateQueries({ queryKey: ['cv-variants'] })
    expect(await screen.findByText(/changed elsewhere since you opened it/)).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Variant name' })).toHaveValue('My edit')
    await user.click(screen.getByRole('button', { name: 'Load the latest version' }))
    expect(screen.getByRole('textbox', { name: 'Variant name' })).toHaveValue('Changed elsewhere')
  })

  it('takes a newer version silently when there are no unsaved edits', async () => {
    const qc = renderEditor('/cv-variants/5')
    await screen.findByRole('textbox', { name: 'Variant name' })
    serverVariant = { ...variant, name: 'Changed elsewhere', updated_at: '2026-11-02T00:00:00Z' }
    await qc.invalidateQueries({ queryKey: ['cv-variants'] })
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Variant name' })).toHaveValue('Changed elsewhere'))
    expect(screen.queryByText(/changed elsewhere since you opened it/)).not.toBeInTheDocument()
  })

  it('shows an error with retry instead of a blank page when the profile fails to load', async () => {
    responses['GET /api/profile/'] = () => jsonResponse({ detail: 'Server error' }, 500)
    renderEditor()
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })
it('drops ids of deleted entries from the selection it saves', async () => {
    const user = userEvent.setup()
    serverVariant = { ...variant, experiences: [2, 77] }
    renderEditor('/cv-variants/5')
    const experience = await screen.findByRole('group', { name: /^Experience/ })
    await user.click(within(experience).getByRole('checkbox', { name: /Lead engineer — Acme/ }))
    await user.click(screen.getByRole('button', { name: 'Save variant' }))
    await waitFor(() => expect(savedBody()).toEqual(expect.objectContaining({ experiences: [2, 1] })))
  })
})

