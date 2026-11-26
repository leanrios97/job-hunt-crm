import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from '../../../shared/feedback/Toaster'
import { jsonResponse } from '../../../test/fixtures'
import { makeEducation, makeExperience, makeProfile, makeProject, makeSkill } from '../../../test/profileFixtures'
import { createTestQueryClient } from '../../../test/render'
import type { Profile } from '../model/types'
import { ProfilePage } from './ProfilePage'
import { chooseOption, optionLabels } from '../../../test/select'

let profile: Profile
let fetchMock: ReturnType<typeof vi.fn>
let failProfile: boolean

const requests = (method: string) =>
  fetchMock.mock.calls
    .filter(([, init]) => (init?.method ?? 'GET') === method)
    .map(([url, init]) => [String(url), init?.body ? JSON.parse(String(init.body)) : undefined])

beforeEach(() => {
  failProfile = false
  profile = makeProfile({
    experiences: [
      makeExperience({ id: 1, role: 'Lead engineer', company: 'Acme', highlights: 'Built X\nShipped Y', order: 0 }),
      makeExperience({ id: 2, role: 'Developer', company: 'Globex', order: 4 }),
    ],
    projects: [makeProject({ id: 1, name: 'Job Hunt CRM', tech: 'Django, React' })],
    skills: [
      makeSkill({ id: 1, name: 'Python', category: 'Languages', order: 0 }),
      makeSkill({ id: 2, name: 'Django', category: 'Backend', order: 1 }),
      makeSkill({ id: 3, name: 'Go', category: 'Languages', order: 2 }),
      makeSkill({ id: 4, name: 'Git', category: '', order: 3 }),
    ],
    education: [makeEducation({ id: 1, degree: 'BSc Computer Science' })],
  })
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    if (url === '/api/profile/' && method === 'GET') return failProfile ? jsonResponse({ detail: 'Server error' }, 500) : jsonResponse(profile)
    if (method === 'DELETE') {
      const id = Number(url.match(/\/(\d+)\/$/)?.[1])
      if (url.includes('/projects/')) profile = { ...profile, projects: profile.projects.filter((p) => p.id !== id) }
      return new Response(null, { status: 204 })
    }
    if (url.endsWith('/reorder/')) return jsonResponse([])
    if (method === 'POST') return jsonResponse({ id: 99, ...JSON.parse(String(init?.body)) }, 201)
    return jsonResponse({ id: 1, ...JSON.parse(String(init?.body ?? '{}')) })
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => vi.unstubAllGlobals())

function renderPage() {
  const qc = createTestQueryClient()
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>
      <Toaster />
    </QueryClientProvider>,
  )
}

const openExperience = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(await screen.findByRole('button', { name: 'Edit Lead engineer — Acme' }))
  return screen.getByRole('dialog', { name: 'Edit experience' })
}

describe('ProfilePage', () => {
  it('indexes every section and shows each one full width', async () => {
    renderPage()
    const nav = await screen.findByRole('navigation', { name: 'Profile sections' })
    expect(within(nav).getAllByRole('link').map((a) => a.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining('Basics'), expect.stringContaining('Experience'), expect.stringContaining('Skills')]),
    )
    expect(screen.getByRole('heading', { name: 'Ana Gómez' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Experience' })).toBeInTheDocument()
  })

  it('shows an error with retry instead of a blank page when the profile fails to load', async () => {
    failProfile = true
    renderPage()
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('links only safe profile URLs', async () => {
    profile = { ...profile, github_url: 'javascript:alert(1)', linkedin_url: 'https://linkedin.com/in/ana' }
    renderPage()
    await screen.findByRole('heading', { name: 'Ana Gómez' })
    expect(screen.getByRole('link', { name: 'linkedin.com/in/ana' })).toHaveAttribute('href', 'https://linkedin.com/in/ana')
    expect(screen.queryByRole('link', { name: /alert/ })).not.toBeInTheDocument()
  })

  it('groups skills as chips under their category, the uncategorized ones in the UI language', async () => {
    renderPage()
    const languages = await screen.findByRole('group', { name: 'Languages' })
    expect(within(languages).getAllByRole('button', { name: /^Edit / }).map((b) => b.textContent)).toEqual(['Python', 'Go'])
    expect(within(screen.getByRole('group', { name: 'Backend' })).getByRole('button', { name: 'Edit Django' })).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: 'Uncategorized' })).getByRole('button', { name: 'Edit Git' })).toBeInTheDocument()
  })

  it('quick-adds a skill with Enter in the chosen category, at the end of the order', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('group', { name: 'Languages' })
    await user.type(screen.getByRole('combobox', { name: 'Category' }), 'Cloud')
    await user.type(screen.getByRole('textbox', { name: 'Skill' }), 'Terraform{Enter}')
    await waitFor(() => expect(requests('POST')).toEqual([['/api/profile/skills/', expect.objectContaining({ name: 'Terraform', category: 'Cloud', order: 4 })]]))
  })

  it('creates a new entry after the last one (order = highest + 1)', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: /Add experience/ }))
    const drawer = screen.getByRole('dialog', { name: 'New experience' })
    await user.type(within(drawer).getByRole('textbox', { name: 'Role' }), 'CTO')
    await user.type(within(drawer).getByRole('textbox', { name: 'Company' }), 'Initech')
    fireEvent.change(within(drawer).getByLabelText('Start date'), { target: { value: '2026-01-01' } })
    await user.click(within(drawer).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(requests('POST')).toEqual([['/api/profile/experiences/', expect.objectContaining({ role: 'CTO', order: 5 })]]))
  })

  it('edits an experience in a drawer with achievements as a list, saved one per line', async () => {
    const user = userEvent.setup()
    renderPage()
    const drawer = await openExperience(user)
    expect(within(drawer).getByRole('textbox', { name: 'Achievement 1' })).toHaveValue('Built X')
    await user.click(within(drawer).getByRole('button', { name: 'Remove achievement 1' }))
    await user.click(within(drawer).getByRole('button', { name: 'Add achievement' }))
    await user.type(within(drawer).getByRole('textbox', { name: 'Achievement 2' }), 'Cut costs 30%')
    await user.click(within(drawer).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(requests('PATCH')).toHaveLength(1))
    const [[url, body]] = requests('PATCH')
    expect(url).toBe('/api/profile/experiences/1/')
    expect(body.highlights).toBe('Shipped Y\nCut costs 30%')
    expect(body).not.toHaveProperty('order')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('inserts a new achievement right after the current one on Enter', async () => {
    const user = userEvent.setup()
    renderPage()
    const drawer = await openExperience(user)
    await user.click(within(drawer).getByRole('textbox', { name: 'Achievement 1' }))
    await user.keyboard('{Enter}')
    const inputs = within(drawer).getAllByRole('textbox', { name: /^Achievement/ })
    expect(inputs.map((i) => (i as HTMLTextAreaElement).value)).toEqual(['Built X', '', 'Shipped Y'])
  })

  it('splits pasted lines into separate achievements', async () => {
    const user = userEvent.setup()
    renderPage()
    const drawer = await openExperience(user)
    const second = within(drawer).getByRole('textbox', { name: 'Achievement 2' })
    await user.clear(second)
    await user.paste('Led a team of 5\n\n- Shipped Z\nCut costs')
    expect(within(drawer).getAllByRole('textbox', { name: /^Achievement/ }).map((i) => (i as HTMLTextAreaElement).value)).toEqual([
      'Built X',
      'Led a team of 5',
      '- Shipped Z',
      'Cut costs',
    ])
  })

  it('asks before discarding unsaved edits on Escape', async () => {
    const user = userEvent.setup()
    renderPage()
    const drawer = await openExperience(user)
    await user.type(within(drawer).getByRole('textbox', { name: 'Role' }), ' II')
    await user.keyboard('{Escape}')
    const confirm = screen.getByRole('alertdialog', { name: 'Discard unsaved changes?' })
    await user.click(within(confirm).getByRole('button', { name: 'Keep editing' }))
    expect(screen.getByRole('dialog', { name: 'Edit experience' })).toBeInTheDocument()
    expect(within(drawer).getByRole('textbox', { name: 'Role' })).toHaveValue('Lead engineer II')
    await user.click(within(drawer).getByRole('button', { name: 'Close' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Discard changes' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.body.style.overflow).toBe('')
  })

  it('closes an untouched drawer without asking', async () => {
    const user = userEvent.setup()
    renderPage()
    await openExperience(user)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('asks before discarding unsaved basics', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Edit basics' }))
    const drawer = screen.getByRole('dialog', { name: 'Edit basics' })
    await user.type(within(drawer).getByRole('textbox', { name: 'Headline' }), '!')
    await user.click(within(drawer).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('alertdialog', { name: 'Discard unsaved changes?' })).toBeInTheDocument()
  })

  it('keeps no manual order field and reorders from the row menu in one request', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Actions for Lead engineer — Acme' }))
    expect(screen.getByRole('menuitem', { name: 'Move up' })).toBeDisabled()
    await user.click(screen.getByRole('menuitem', { name: 'Move down' }))
    await waitFor(() => expect(requests('POST')).toEqual([['/api/profile/experiences/reorder/', { ids: [2, 1] }]]))
    expect(requests('PATCH')).toEqual([])
  })

  it('moves a skill within its category from its drawer', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Edit Python' }))
    const drawer = screen.getByRole('dialog', { name: 'Edit skill' })
    expect(within(drawer).getByRole('button', { name: 'Move earlier' })).toBeDisabled()
    await user.click(within(drawer).getByRole('button', { name: 'Move later' }))
    // Go moves before Python; the other categories keep their place.
    await waitFor(() => expect(requests('POST')).toEqual([['/api/profile/skills/reorder/', { ids: [3, 1, 2, 4] }]]))
  })

  it('deletes from the drawer after an in-app confirmation, then unlocks the page and keeps the focus on the section', async () => {
    const user = userEvent.setup()
    const nativeConfirm = vi.spyOn(window, 'confirm')
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Edit Job Hunt CRM' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Edit project' })).getByRole('button', { name: 'Delete entry' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Delete this entry?' })
    expect(requests('DELETE')).toEqual([])
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(requests('DELETE')).toEqual([['/api/profile/projects/1/', undefined]])
    expect(screen.queryByRole('button', { name: 'Edit Job Hunt CRM' })).not.toBeInTheDocument()
    expect(document.body.style.overflow).toBe('')
    expect(within(screen.getByRole('region', { name: 'Projects' })).getByRole('heading', { level: 2 })).toHaveFocus()
    expect(nativeConfirm).not.toHaveBeenCalled()
  })

  it('previews the master CV', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Preview CV' }))
    const preview = within(screen.getByRole('dialog', { name: 'Master CV preview' })).getByRole('region', { name: 'CV preview' })
    expect(within(preview).getByRole('heading', { level: 1, name: 'Ana Gómez' })).toBeInTheDocument()
    expect(within(preview).getByText('Shipped Y')).toBeInTheDocument()
  })
})

describe('ProfilePage projects by experience', () => {
  beforeEach(() => {
    profile = {
      ...profile,
      experiences: [
        makeExperience({ id: 1, role: 'Lead engineer', company: 'Acme', order: 0 }),
        makeExperience({ id: 2, role: 'Consultant', company: 'Globex', employment_type: 'freelance', order: 1 }),
      ],
      projects: [
        makeProject({ id: 1, name: 'Side tool', order: 0 }),
        makeProject({ id: 2, name: 'Shop', experience: 2, order: 1 }),
        makeProject({ id: 3, name: 'Billing', experience: 1, order: 2 }),
        makeProject({ id: 4, name: 'Blog', order: 3 }),
      ],
    }
  })

  it('marks freelance experiences in the list', async () => {
    renderPage()
    const section = await screen.findByRole('region', { name: 'Experience' })
    const freelance = within(section).getByRole('button', { name: 'Edit Consultant — Globex' })
    expect(within(freelance).getByText('Freelance')).toBeInTheDocument()
    expect(within(within(section).getByRole('button', { name: 'Edit Lead engineer — Acme' })).queryByText('Freelance')).not.toBeInTheDocument()
  })

  it('saves the employment type chosen in the experience drawer', async () => {
    const user = userEvent.setup()
    renderPage()
    const drawer = await openExperience(user)
    const select = within(drawer).getByRole('combobox', { name: 'Employment type' })
    expect(select).toHaveValue('employee')
    await chooseOption(user, select, 'Freelance')
    await user.click(within(drawer).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(requests('PATCH')).toEqual([['/api/profile/experiences/1/', expect.objectContaining({ employment_type: 'freelance' })]]))
  })

  it('groups projects under their experience, in experience order, then the personal ones', async () => {
    renderPage()
    const section = await screen.findByRole('region', { name: 'Projects' })
    const groups = within(section).getAllByRole('group')
    expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual(['Acme — Lead engineer', 'Globex — Consultant', 'Personal projects'])
    expect(within(groups[0]).getByText('Employee')).toBeInTheDocument()
    expect(within(groups[1]).getByText('Freelance')).toBeInTheDocument()
    const names = (group: HTMLElement) => within(group).getAllByRole('button', { name: /^Edit / }).map((b) => b.textContent)
    expect(names(groups[0])).toEqual(['Billing'])
    expect(names(groups[1])).toEqual(['Shop'])
    expect(names(groups[2])).toEqual(['Side tool', 'Blog'])
  })

  it('reorders a project within its group and sends every project in one request', async () => {
    const user = userEvent.setup()
    renderPage()
    const personal = await screen.findByRole('group', { name: 'Personal projects' })
    await user.click(within(personal).getByRole('button', { name: 'Actions for Side tool' }))
    expect(screen.getByRole('menuitem', { name: 'Move up' })).toBeDisabled()
    await user.click(screen.getByRole('menuitem', { name: 'Move down' }))
    await waitFor(() => expect(requests('POST')).toEqual([['/api/profile/projects/reorder/', { ids: [3, 2, 4, 1] }]]))
  })

  it('links a project to an experience, or none for a personal project', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Edit Side tool' }))
    const drawer = screen.getByRole('dialog', { name: 'Edit project' })
    const select = within(drawer).getByRole('combobox', { name: 'Experience' })
    expect(select).toHaveValue('')
    expect(await optionLabels(user, select)).toEqual([
      'None (personal project)',
      'Acme — Lead engineer',
      'Globex — Consultant',
    ])
    await chooseOption(user, select, 'Globex — Consultant')
    await user.click(within(drawer).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(requests('PATCH')).toEqual([['/api/profile/projects/1/', expect.objectContaining({ experience: 2 })]]))
  })

  it('unlinks a project by choosing no experience', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Edit Shop' }))
    const drawer = screen.getByRole('dialog', { name: 'Edit project' })
    await chooseOption(user, within(drawer).getByRole('combobox', { name: 'Experience' }), 'None (personal project)')
    await user.click(within(drawer).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(requests('PATCH')).toEqual([['/api/profile/projects/2/', expect.objectContaining({ experience: null })]]))
  })
})

describe('ProfilePage project with a stale experience', () => {
  it('saves an unrelated edit of an orphan project as a personal project', async () => {
    profile = { ...profile, projects: [makeProject({ id: 7, name: 'Orphan', experience: 99 })] }
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Edit Orphan' }))
    const drawer = screen.getByRole('dialog', { name: 'Edit project' })
    expect(within(drawer).getByRole('combobox', { name: 'Experience' })).toHaveValue('')
    await user.type(within(drawer).getByRole('textbox', { name: 'Name' }), ' 2')
    await user.click(within(drawer).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(requests('PATCH')).toEqual([['/api/profile/projects/7/', expect.objectContaining({ name: 'Orphan 2', experience: null })]]))
  })
})
