import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Contact } from '../../../contacts'
import { addDaysIso } from '../../../../shared/lib'
import { jsonResponse, makeApplication, makeChoices, makeStatusChoice, paginated } from '../../../../test/fixtures'
import type { Company } from '../../../companies'
import { ApplicationFormPage } from './ApplicationFormPage'

let choices = makeChoices()
let existingApplication = makeApplication({ company: 10 })

function makeCompany(id: number, name: string): Company {
  return {
    id,
    name,
    website: '',
    industry: '',
    location: '',
    notes: '',
    created_at: '2026-10-01T00:00:00Z',
    updated_at: '2026-10-01T00:00:00Z',
  } as Company
}

function makeContact(overrides: Partial<Contact>): Contact {
  return {
    id: 1,
    company: null,
    company_name: null,
    full_name: 'Someone',
    role: '',
    email: '',
    phone: '',
    linkedin_url: '',
    notes: '',
    created_at: '2026-10-01T00:00:00Z',
    updated_at: '2026-10-01T00:00:00Z',
    ...overrides,
  }
}

const companyList = [makeCompany(10, 'Acme'), makeCompany(20, 'Globex')]
const contactList = [
  makeContact({ id: 1, full_name: 'Ana Torres', company: 10, company_name: 'Acme' }),
  makeContact({ id: 2, full_name: 'Bob Smith', company: 20, company_name: 'Globex' }),
  makeContact({ id: 3, full_name: 'Carla Recruiter' }),
]

type Call = { url: string; method: string; body: unknown }
let calls: Call[]
let createContactResponse: () => Response

function renderEdit(path = '/applications/1/edit') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(
    [
      { path: '/applications/:id/edit', element: <ApplicationFormPage /> },
      { path: '/applications/new', element: <ApplicationFormPage /> },
      { path: '/applications/:id', element: <p>Detail page</p> },
    ],
    { initialEntries: [path] },
  )
  render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

const posts = (prefix: string) => calls.filter((c) => c.method !== 'GET' && c.url.startsWith(prefix))

beforeEach(() => {
  calls = []
  choices = makeChoices()
  existingApplication = makeApplication({ company: 10 })
  createContactResponse = () =>
    jsonResponse(makeContact({ id: 99, full_name: 'Dana New', email: 'dana@acme.io', company: 10, company_name: 'Acme' }), 201)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET'
      const body = init.body ? JSON.parse(String(init.body)) : undefined
      calls.push({ url, method, body })
      if (url.startsWith('/api/choices/')) return jsonResponse(choices)
      if (url.startsWith('/api/applications/1/')) {
        if (method === 'PATCH') return jsonResponse(makeApplication({ ...body, company_name: 'Acme' }))
        return jsonResponse(existingApplication)
      }
      if (url.startsWith('/api/companies/')) return jsonResponse(paginated(companyList))
      if (url.startsWith('/api/contacts/')) {
        if (method === 'POST') return createContactResponse()
        return jsonResponse(paginated(contactList))
      }
      return jsonResponse(paginated([]))
    }),
  )
})

afterEach(() => vi.unstubAllGlobals())

async function openForm() {
  const user = userEvent.setup()
  const router = renderEdit()
  const picker = await screen.findByRole('combobox', { name: 'Add an existing contact' })
  // Wait for the contact list to arrive.
  await within(picker).findByRole('option', { name: 'Ana Torres' })
  return { user, router, picker }
}

describe('ApplicationForm contacts', () => {
  it('lists contacts of the selected company first, then the rest', async () => {
    const { picker } = await openForm()
    const groups = within(picker).getAllByRole('group')
    expect(groups.map((g) => g.getAttribute('label'))).toEqual(['Acme contacts', 'Other contacts'])
    expect(within(groups[0]).getAllByRole('option').map((o) => o.textContent)).toEqual(['Ana Torres'])
    expect(within(groups[1]).getAllByRole('option').map((o) => o.textContent)).toEqual(['Bob Smith (Globex)', 'Carla Recruiter'])
  })

  it('adds an existing contact as a removable chip and saves its id', async () => {
    const { user, picker } = await openForm()
    await user.selectOptions(picker, 'Ana Torres')

    const selected = screen.getByRole('list', { name: 'Selected contacts' })
    expect(within(selected).getByText('Ana Torres')).toBeInTheDocument()
    // Already-selected contacts leave the picker and it resets.
    expect(within(picker).queryByRole('option', { name: 'Ana Torres' })).not.toBeInTheDocument()
    expect(picker).toHaveValue('')

    await user.selectOptions(picker, 'Carla Recruiter')
    await user.click(within(selected).getByRole('button', { name: 'Remove Carla Recruiter' }))
    expect(within(selected).queryByText('Carla Recruiter')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Save application' }))
    await screen.findByText('Detail page')
    const [patch] = posts('/api/applications/1/')
    expect(patch.method).toBe('PATCH')
    expect((patch.body as { contacts: number[] }).contacts).toEqual([1])
  })

  it('validates required name and email and the email format in the dialog', async () => {
    const { user } = await openForm()
    const trigger = screen.getByRole('button', { name: 'Create new contact' })
    await user.click(trigger)

    const dialog = screen.getByRole('dialog', { name: 'New contact' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(within(dialog).getByLabelText(/Full name/)).toHaveFocus()

    await user.click(within(dialog).getByRole('button', { name: 'Create contact' }))
    expect(within(dialog).getByText('Full name is required.')).toBeInTheDocument()
    expect(within(dialog).getByText('Email is required.')).toBeInTheDocument()
    expect(within(dialog).getByLabelText(/Full name/)).toHaveAttribute('aria-invalid', 'true')

    await user.type(within(dialog).getByLabelText(/Full name/), 'Dana New')
    await user.type(within(dialog).getByLabelText(/Email/), 'not-an-email')
    await user.click(within(dialog).getByRole('button', { name: 'Create contact' }))
    expect(within(dialog).queryByText('Full name is required.')).not.toBeInTheDocument()
    expect(within(dialog).getByText('Enter a valid email address.')).toBeInTheDocument()

    expect(posts('/api/contacts/')).toHaveLength(0)
    expect(posts('/api/applications/')).toHaveLength(0)
  })

  it('creates a contact with the application company by default and selects it', async () => {
    const { user } = await openForm()
    const trigger = screen.getByRole('button', { name: 'Create new contact' })
    await user.click(trigger)
    const dialog = screen.getByRole('dialog', { name: 'New contact' })

    expect(within(dialog).getByRole('combobox', { name: /Company/ })).toHaveValue('10')
    await user.type(within(dialog).getByLabelText(/Full name/), 'Dana New')
    await user.type(within(dialog).getByLabelText(/Email/), 'dana@acme.io')
    await user.type(within(dialog).getByLabelText(/Phone/), '+54 11 5555')
    await user.click(within(dialog).getByRole('button', { name: 'Create contact' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(trigger).toHaveFocus()
    const [post] = posts('/api/contacts/')
    expect(post.method).toBe('POST')
    expect(post.body).toMatchObject({ full_name: 'Dana New', email: 'dana@acme.io', phone: '+54 11 5555', company: 10 })
    // Creating the contact must not submit the application form.
    expect(posts('/api/applications/')).toHaveLength(0)

    const selected = screen.getByRole('list', { name: 'Selected contacts' })
    expect(within(selected).getByText('Dana New')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Save application' }))
    await screen.findByText('Detail page')
    const [patch] = posts('/api/applications/1/')
    expect((patch.body as { contacts: number[] }).contacts).toEqual([99])
  })

  it('shows API validation errors inline and keeps the dialog open', async () => {
    createContactResponse = () => jsonResponse({ email: ['Enter a valid email address (server).'] }, 400)
    const { user } = await openForm()
    await user.click(screen.getByRole('button', { name: 'Create new contact' }))
    const dialog = screen.getByRole('dialog', { name: 'New contact' })
    await user.type(within(dialog).getByLabelText(/Full name/), 'Dana New')
    await user.type(within(dialog).getByLabelText(/Email/), 'dana@acme.io')
    await user.click(within(dialog).getByRole('button', { name: 'Create contact' }))

    expect(await within(dialog).findByText('Enter a valid email address (server).')).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Selected contacts' })).not.toBeInTheDocument()
  })

  it('closes on Escape and Cancel, returning focus to the trigger', async () => {
    const { user } = await openForm()
    const trigger = screen.getByRole('button', { name: 'Create new contact' })

    await user.click(trigger)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()

    await user.click(trigger)
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    expect(posts('/api/contacts/')).toHaveLength(0)
  })
})

describe('ApplicationForm catalogs', () => {
  const optionValues = (name: string) =>
    within(screen.getByRole('combobox', { name })).getAllByRole('option').map((o) => (o as HTMLOptionElement).value)

  it('offers user-created items and hides inactive ones', async () => {
    choices.status.splice(2, 0, makeStatusChoice('on_hold', 'orange', { label: 'On hold' }))
    choices.status = choices.status.map((s) => (s.value === 'ghosted' ? { ...s, is_active: false } : s))
    renderEdit()
    const status = await screen.findByRole('combobox', { name: 'Status' })
    await within(status).findByRole('option', { name: 'On hold' })
    expect(optionValues('Status')).toContain('on_hold')
    expect(optionValues('Status')).not.toContain('ghosted')
  })

  it("keeps an inactive current value selectable so the form still saves", async () => {
    choices.source = choices.source.map((s) => (s.value === 'indeed' ? { ...s, is_active: false } : s))
    existingApplication = makeApplication({ company: 10, source: 'indeed' })
    renderEdit()
    const source = await screen.findByRole('combobox', { name: 'Source' })
    await waitFor(() => expect(source).toHaveValue('indeed'))
    expect(optionValues('Source')).toContain('indeed')
  })

  it('preselects the catalog defaults for a new application', async () => {
    choices.status = choices.status.map((s) => ({ ...s, is_default: s.value === 'draft' }))
    renderEdit('/applications/new')
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Status' })).toHaveValue('draft'))
    expect(screen.getByRole('combobox', { name: 'Source' })).toHaveValue('linkedin')
    expect(screen.getByRole('combobox', { name: 'Stage reached' })).toHaveValue('none')
  })
})

describe('ApplicationForm next step', () => {
  async function openNextStep() {
    const user = userEvent.setup()
    renderEdit()
    const action = await screen.findByRole('textbox', { name: 'Next step' })
    const due = screen.getByLabelText('Due date')
    return { user, action, due }
  }

  it('requires a due date when a next step is written, without submitting', async () => {
    const { user, action } = await openNextStep()
    await user.type(action, 'Send follow-up email')
    await user.click(screen.getByRole('button', { name: 'Save application' }))
    expect(await screen.findByText('Set a due date for the next step.')).toBeInTheDocument()
    expect(screen.getByLabelText('Due date')).toHaveAttribute('aria-invalid', 'true')
    expect(posts('/api/applications/')).toHaveLength(0)
  })

  it('requires a next step when a due date is set', async () => {
    const { user, due } = await openNextStep()
    await user.type(due, '2026-11-05')
    await user.click(screen.getByRole('button', { name: 'Save application' }))
    expect(await screen.findByText('Describe the next step for this due date.')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Next step' })).toHaveAttribute('aria-invalid', 'true')
    expect(posts('/api/applications/')).toHaveLength(0)
  })

  it('fills the due date from a quick pick and saves both fields', async () => {
    const { user, action, due } = await openNextStep()
    await user.type(action, 'Call the recruiter')
    await user.click(screen.getByRole('button', { name: 'In 3 days' }))
    expect(due).toHaveValue(addDaysIso(3))
    await user.click(screen.getByRole('button', { name: 'Save application' }))
    await screen.findByText('Detail page')
    const [patch] = posts('/api/applications/1/')
    expect(patch.body).toMatchObject({ next_action: 'Call the recruiter', next_action_due: addDaysIso(3) })
  })

  it('clears an existing next step and sends null for the date', async () => {
    existingApplication = makeApplication({ company: 10, next_action: 'Old step', next_action_due: '2026-10-20' })
    const { user, action } = await openNextStep()
    await waitFor(() => expect(action).toHaveValue('Old step'))
    await user.click(screen.getByRole('button', { name: 'Clear next step' }))
    expect(action).toHaveValue('')
    await user.click(screen.getByRole('button', { name: 'Save application' }))
    await screen.findByText('Detail page')
    const [patch] = posts('/api/applications/1/')
    expect(patch.body).toMatchObject({ next_action: '', next_action_due: null })
  })
})

describe('ApplicationForm posting data', () => {
  async function openPosting() {
    const user = userEvent.setup()
    renderEdit()
    const min = await screen.findByRole('textbox', { name: 'Minimum salary' })
    return { user, min }
  }

  it('groups the posting fields under their own section', async () => {
    await openPosting()
    expect(screen.getByRole('heading', { name: 'Posting details' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Maximum salary' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Currency' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Period' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Work mode' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Location' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Seniority' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Job description' })).toBeInTheDocument()
    // The user's own ask stays apart from the posted range.
    expect(screen.getByRole('textbox', { name: 'Your salary expectation' })).toBeInTheDocument()
  })

  it('saves the posting data', async () => {
    const { user, min } = await openPosting()
    await user.type(min, '2000')
    await user.type(screen.getByRole('textbox', { name: 'Maximum salary' }), '2800')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Currency' }), 'USD')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Period' }), 'monthly')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Work mode' }), 'remote')
    await user.type(screen.getByRole('textbox', { name: 'Location' }), 'Córdoba')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Seniority' }), 'semi_senior')
    await user.type(screen.getByRole('textbox', { name: 'Job description' }), 'Python{enter}Django')
    await user.click(screen.getByRole('button', { name: 'Save application' }))
    await screen.findByText('Detail page')
    const [patch] = posts('/api/applications/1/')
    expect(patch.body).toMatchObject({
      salary_min: '2000',
      salary_max: '2800',
      salary_currency: 'USD',
      salary_period: 'monthly',
      work_mode: 'remote',
      location: 'Córdoba',
      seniority: 'semi_senior',
      job_description: 'Python\nDjango',
    })
  })

  it('asks for a currency when an amount is set, without submitting', async () => {
    const { user, min } = await openPosting()
    await user.type(min, '2000')
    await user.click(screen.getByRole('button', { name: 'Save application' }))
    expect(await screen.findByText('Choose the currency of the range.')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Currency' })).toHaveAttribute('aria-invalid', 'true')
    expect(posts('/api/applications/')).toHaveLength(0)
  })

  it('rejects a maximum below the minimum, without submitting', async () => {
    const { user, min } = await openPosting()
    await user.type(min, '3000')
    await user.type(screen.getByRole('textbox', { name: 'Maximum salary' }), '2000')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Currency' }), 'ARS')
    await user.click(screen.getByRole('button', { name: 'Save application' }))
    expect(await screen.findByText('The maximum cannot be lower than the minimum.')).toBeInTheDocument()
    expect(posts('/api/applications/')).toHaveLength(0)
  })

  it('takes amounts as decimal text and sends a comma as a dot', async () => {
    const { user, min } = await openPosting()
    expect(min).toHaveAttribute('inputmode', 'decimal')
    await user.type(min, '2500,50')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Currency' }), 'USD')
    await user.click(screen.getByRole('button', { name: 'Save application' }))
    await screen.findByText('Detail page')
    expect(posts('/api/applications/1/')[0].body).toMatchObject({ salary_min: '2500.50', salary_max: null })
  })

  it('keeps an invalid amount and explains it, without submitting', async () => {
    const { user, min } = await openPosting()
    await user.type(min, '2k')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Currency' }), 'USD')
    await user.click(screen.getByRole('button', { name: 'Save application' }))
    expect(await screen.findByText('Enter a number with up to 2 decimals, e.g. 2500 or 2500.50.')).toBeInTheDocument()
    expect(min).toHaveValue('2k')
    expect(min).toHaveAttribute('aria-invalid', 'true')
    expect(posts('/api/applications/')).toHaveLength(0)
  })

  it('offers the posting choices served by the API', async () => {
    choices = makeChoices({ work_mode: [...makeChoices().work_mode, { value: 'flexible', label: 'Flexible' }] })
    await openPosting()
    const workMode = screen.getByRole('combobox', { name: 'Work mode' })
    expect(within(workMode).getByRole('option', { name: 'Flexible' })).toBeInTheDocument()
    expect(within(workMode).getByRole('option', { name: 'Remote' })).toBeInTheDocument()
  })
})
