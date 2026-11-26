import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse } from '../../../test/fixtures'
import { makeEffective, makePreferences } from '../../../test/opportunityFixtures'
import { createTestQueryClient } from '../../../test/render'
import type { SearchPreferences } from '../model/types'
import { PreferencesPanel } from './PreferencesPanel'
import { chooseOption } from '../../../test/select'

const PREFS: SearchPreferences = makePreferences()

function setup(put: (body: unknown) => Response = () => jsonResponse(PREFS), prefs: SearchPreferences = PREFS) {
  const puts: unknown[] = []
  const fetch = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    if (init.method === 'PUT') {
      const body = JSON.parse(String(init.body))
      puts.push(body)
      return put(body)
    }
    if (String(input).endsWith('/preferences/effective/')) return jsonResponse(makeEffective())
    return jsonResponse(String(input).includes('preferences') ? prefs : {})
  })
  vi.stubGlobal('fetch', fetch)
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <PreferencesPanel />
    </QueryClientProvider>,
  )
  return { puts, user: userEvent.setup() }
}

afterEach(() => vi.unstubAllGlobals())

const field = () => screen.findByLabelText('LinkedIn Posts searches')

describe('PreferencesPanel post queries', () => {
  it('shows the saved phrases, one per line, with a counter and a helper text', async () => {
    setup()
    expect(await field()).toHaveValue('hiring python')
    expect(screen.getByText('1 of 10 phrases')).toBeInTheDocument()
    expect(screen.getByText(/Leave it empty to use automatic searches built from your keywords/)).toBeInTheDocument()
  })

  it('saves the trimmed, deduplicated phrases', async () => {
    const { puts, user } = setup()
    const input = await field()
    fireEvent.change(input, { target: { value: '  hiring react  \n\nhiring react\nbusco dev python remoto' } })
    expect(screen.getByText('2 of 10 phrases')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save preferences' }))
    await waitFor(() => expect(puts).toHaveLength(1))
    expect(puts[0]).toMatchObject({ keywords: ['python'], post_queries: ['hiring react', 'busco dev python remoto'] })
  })

  it('an empty field saves an empty list, meaning automatic queries', async () => {
    const { puts, user } = setup()
    fireEvent.change(await field(), { target: { value: '' } })
    await user.click(screen.getByRole('button', { name: 'Save preferences' }))
    await waitFor(() => expect(puts).toHaveLength(1))
    expect(puts[0]).toMatchObject({ post_queries: [] })
  })

  it('blocks saving more than 10 phrases', async () => {
    const { puts, user } = setup()
    fireEvent.change(await field(), { target: { value: Array.from({ length: 11 }, (_, i) => `phrase ${i}`).join('\n') } })
    expect(screen.getByText('Use at most 10 phrases.')).toBeInTheDocument()
    expect(screen.getByLabelText('LinkedIn Posts searches')).toBeInvalid()
    await user.click(screen.getByRole('button', { name: 'Save preferences' }))
    expect(puts).toHaveLength(0)
  })

  it('blocks saving a phrase longer than 500 characters, naming its line', async () => {
    const { puts, user } = setup()
    fireEvent.change(await field(), { target: { value: `ok\n${'x'.repeat(501)}` } })
    expect(screen.getByText('Phrase 2 is longer than 500 characters.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save preferences' }))
    expect(puts).toHaveLength(0)
  })

  it('warns about too many boolean operators without blocking the save', async () => {
    const { puts, user } = setup()
    fireEvent.change(await field(), { target: { value: 'a AND b OR c NOT d AND e OR f AND g' } })
    expect(screen.getByText(/Phrase 1 has more than 5 AND\/OR\/NOT operators/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save preferences' }))
    await waitFor(() => expect(puts).toHaveLength(1))
  })

  it('shows the backend validation error next to the field', async () => {
    const { user } = setup(() => jsonResponse({ post_queries: ['Ensure this field has no more than 10 elements.'] }, 400))
    await field()
    await user.click(screen.getByRole('button', { name: 'Save preferences' }))
    expect(await screen.findByText('Ensure this field has no more than 10 elements.')).toBeInTheDocument()
  })
})

describe('PreferencesPanel shows the shared search parameters', () => {
  it('renders the same sections as the Settings tab, inside the preferences card', async () => {
    setup()
    expect(await screen.findByRole('heading', { name: 'Search preferences' })).toBeInTheDocument()
    for (const name of ['What I search', 'What I accept', 'What I reject', 'Fine tuning', 'Current limits and budget']) {
      expect(await screen.findByRole('region', { name })).toBeInTheDocument()
    }
    expect(screen.getByRole('combobox', { name: 'Maximum English level you accept' })).toHaveValue('A2')
  })

  it('saves the new rules together with the old fields', async () => {
    const { puts, user } = setup()
    await chooseOption(user, await screen.findByRole('combobox', { name: 'Maximum English level you accept' }), 'any')
    await user.click(screen.getByRole('button', { name: 'Save preferences' }))
    await waitFor(() => expect(puts).toHaveLength(1))
    expect(puts[0]).toMatchObject({ keywords: ['python'], post_queries: ['hiring python'], max_english_level: 'any' })
  })
})
