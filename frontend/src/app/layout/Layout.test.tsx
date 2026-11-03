import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse, notificationList } from '../../test/fixtures'
import { Layout } from './Layout'

function renderLayout(path = '/') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: <Layout />,
        children: [
          { index: true, element: <p>home</p> },
          { path: 'applications', element: <p>applications page</p> },
          { path: 'companies', element: <p>companies page</p> },
        ],
      },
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

const menuButton = () => screen.getByRole('button', { name: 'Open menu' })
const sidebar = () => document.getElementById(menuButton().getAttribute('aria-controls')!)!

// The top bar hosts the notification bell, which polls the API.
beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => jsonResponse(notificationList([]))),
  )
})

afterEach(() => vi.unstubAllGlobals())

describe('Layout sidebar', () => {
  it('holds the brand and every navigation link', () => {
    renderLayout()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    const names = within(nav)
      .getAllByRole('link')
      .map((link) => link.textContent)
    expect(names).toEqual(['Dashboard', 'Metrics', 'Applications', 'Prospects', 'Companies', 'Contacts', 'Conversations', 'Profile', 'CV variants', 'Settings'])
    expect(within(nav).getByRole('link', { name: 'Prospects' })).toHaveAttribute('href', '/prospects')
    expect(within(nav).getByRole('link', { name: 'Metrics' })).toHaveAttribute('href', '/metrics')
    expect(sidebar()).toContainElement(nav)
    expect(within(sidebar()).getByText('Job Hunt CRM')).toBeInTheDocument()
  })

  it('groups the links under labelled sections, in order', () => {
    renderLayout()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    const groups = within(nav)
      .getAllByRole('list')
      .map((list) => {
        const headingId = list.getAttribute('aria-labelledby')
        const heading = headingId ? document.getElementById(headingId)!.textContent : null
        return [heading, within(list).getAllByRole('link').map((link) => link.textContent)]
      })
    expect(groups).toEqual([
      ['General', ['Dashboard', 'Metrics']],
      ['Job search', ['Applications', 'Prospects']],
      ['Network', ['Companies', 'Contacts']],
      ['Assistant', ['Conversations']],
      ['My CV', ['Profile', 'CV variants']],
      [null, ['Settings']],
    ])
    for (const name of ['General', 'Job search', 'Network', 'Assistant', 'My CV']) {
      expect(within(nav).getByRole('heading', { name })).toBeInTheDocument()
      expect(within(nav).getByRole('list', { name })).toBeInTheDocument()
    }
  })

  it('pins Settings at the bottom, after every section', () => {
    renderLayout()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    const settings = within(nav).getByRole('link', { name: 'Settings' })
    const lists = within(nav).getAllByRole('list')
    expect(lists[lists.length - 1]).toContainElement(settings)
    expect(settings.closest('[data-pinned]')).not.toBeNull()
  })

  it('keeps an icon on every link', () => {
    renderLayout()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    for (const link of within(nav).getAllByRole('link')) {
      expect(link.querySelector('svg[aria-hidden="true"]')).not.toBeNull()
    }
  })

  it('translates the section headings to Spanish', async () => {
    const { default: i18n } = await import('../../shared/i18n')
    await i18n.changeLanguage('es')
    renderLayout()
    const nav = screen.getByRole('navigation', { name: 'Principal' })
    for (const name of ['General', 'Búsqueda', 'Red', 'Asistente', 'Mi CV']) {
      expect(within(nav).getByRole('heading', { name })).toBeInTheDocument()
    }
    expect(within(nav).getByRole('link', { name: 'Configuración' })).toBeInTheDocument()
  })

  it('highlights the active route only', () => {
    renderLayout('/applications')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('link', { name: 'Applications' })).toHaveAttribute('aria-current', 'page')
    // The dashboard link matches "/" exactly, so it is not active on nested routes.
    expect(within(nav).getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute('aria-current')
  })

  it('keeps the quick actions in the top bar, outside the sidebar', () => {
    renderLayout()
    const topBar = screen.getByRole('banner')
    expect(within(topBar).getByRole('button', { name: /^Notifications/ })).toBeInTheDocument()
    expect(within(topBar).getByRole('group', { name: 'Language' })).toBeInTheDocument()
    expect(within(topBar).queryByRole('navigation')).not.toBeInTheDocument()
  })
})

describe('Layout mobile menu', () => {
  it('wires the hamburger button to the sidebar and starts closed', () => {
    renderLayout()
    expect(menuButton()).toHaveAttribute('aria-expanded', 'false')
    expect(sidebar()).toHaveAttribute('data-open', 'false')
  })

  it('opens with the button and closes with the close button', async () => {
    const user = userEvent.setup()
    renderLayout()
    await user.click(menuButton())
    expect(menuButton()).toHaveAttribute('aria-expanded', 'true')
    expect(sidebar()).toHaveAttribute('data-open', 'true')
    const close = screen.getByRole('button', { name: 'Close menu' })
    expect(close).toHaveFocus()

    await user.click(close)
    expect(menuButton()).toHaveAttribute('aria-expanded', 'false')
    expect(menuButton()).toHaveFocus()
  })

  it('closes on Escape and returns focus to the menu button', async () => {
    const user = userEvent.setup()
    renderLayout()
    await user.click(menuButton())
    await user.keyboard('{Escape}')
    expect(menuButton()).toHaveAttribute('aria-expanded', 'false')
    expect(sidebar()).toHaveAttribute('data-open', 'false')
    expect(menuButton()).toHaveFocus()
  })

  it('closes on a backdrop click', async () => {
    const user = userEvent.setup()
    renderLayout()
    await user.click(menuButton())
    await user.click(screen.getByTestId('sidebar-backdrop'))
    expect(menuButton()).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByTestId('sidebar-backdrop')).not.toBeInTheDocument()
  })

  it('closes after navigating with a link', async () => {
    const user = userEvent.setup()
    const router = renderLayout()
    await user.click(menuButton())
    await user.click(screen.getByRole('link', { name: 'Companies' }))
    expect(router.state.location.pathname).toBe('/companies')
    expect(await screen.findByText('companies page')).toBeInTheDocument()
    expect(menuButton()).toHaveAttribute('aria-expanded', 'false')
  })

  it('translates the menu labels to Spanish', async () => {
    const { default: i18n } = await import('../../shared/i18n')
    await i18n.changeLanguage('es')
    const user = userEvent.setup()
    renderLayout()
    await user.click(screen.getByRole('button', { name: 'Abrir menú' }))
    expect(screen.getByRole('button', { name: 'Cerrar menú' })).toBeInTheDocument()
  })
})

describe('Layout assistant', () => {
  it('offers the assistant bubble on every page, outside the main content', () => {
    renderLayout('/applications')
    const bubble = screen.getByRole('button', { name: 'Assistant' })
    expect(bubble).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('main')).not.toContainElement(bubble)
  })
})
