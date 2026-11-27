import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse, paginated } from '../../../test/fixtures'
import { createTestQueryClient } from '../../../test/render'
import { chooseOption, optionLabels } from '../../../test/select'
import type { Contact } from '../model/types'
import { ContactForm } from './ContactForm'

let fetchMock: ReturnType<typeof vi.fn>

const saved: Contact = {
  id: 9,
  company: null,
  company_name: null,
  full_name: 'Fia Founder',
  role: 'CTO & Co-founder',
  level: 'founder',
  email: '',
  phone: '',
  linkedin_url: '',
  notes: '',
  has_prospect: false,
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
}

function renderForm(contact?: Contact) {
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <ContactForm contact={contact} />
    </QueryClientProvider>,
  )
}

const savedBody = () => {
  const call = fetchMock.mock.calls.find(([url, init]) => String(url).startsWith('/api/contacts/') && init?.method && init.method !== 'GET')
  return JSON.parse(String(call?.[1]?.body))
}

beforeEach(() => {
  fetchMock = vi.fn(async (url: string) => (String(url).startsWith('/api/companies/') ? jsonResponse(paginated([])) : jsonResponse(saved, 201)))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => vi.unstubAllGlobals())

describe('ContactForm level', () => {
  it('offers every level plus "Not set" and saves the chosen one', async () => {
    const user = userEvent.setup()
    renderForm()
    await user.type(screen.getByRole('textbox', { name: /Full name/ }), 'Fia Founder')
    const level = screen.getByRole('combobox', { name: 'Level' })
    expect(await optionLabels(user, level)).toEqual([
      'Not set',
      'Founder',
      'C-level',
      'Engineering leader',
      'Tech lead',
      'Recruiter / talent',
      'Other',
    ])
    await chooseOption(user, level, 'Founder')
    await user.click(screen.getByRole('button', { name: 'Save contact' }))
    await waitFor(() => expect(savedBody()).toMatchObject({ full_name: 'Fia Founder', level: 'founder' }))
  })

  it('starts from the contact level and can clear it', async () => {
    const user = userEvent.setup()
    renderForm(saved)
    const level = screen.getByRole('combobox', { name: 'Level' })
    expect(level).toHaveTextContent('Founder')
    await chooseOption(user, level, 'Not set')
    await user.click(screen.getByRole('button', { name: 'Save contact' }))
    await waitFor(() => expect(savedBody()).toMatchObject({ level: '' }))
  })
})
