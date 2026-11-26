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
          { path: 'contacts', element: <p>contacts page</p> },
          { path: '*', element: <p>other page</p> },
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
// The module entries, without the sub-module links listed under the current module.
const moduleLinks = (nav: HTMLElement) => within(nav).getAllByRole('link').filter((link) => !link.closest('.nav-sub'))

// The top bar hosts the notification bell, which polls the API.
beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => jsonResponse(notificationList([]))),
  )
})

afterEach(() => vi.unstubAllGlobals())

describe('Layout sidebar', () => {
  it('holds the brand and one entry per module', () => {
    renderLayout()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    const names = moduleLinks(nav).map((link) => link.textContent)
    expect(names).toEqual(['Home', 'Job search', 'Network', 'Contenido', 'Assistant', 'My CV', 'Settings'])
    expect(within(nav).getByRole('link', { name: 'Job search' })).toHaveAttribute('href', '/applications')
    expect(within(nav).getByRole('link', { name: 'Network' })).toHaveAttribute('href', '/companies')
    expect(within(nav).getByRole('link', { name: 'Assistant' })).toHaveAttribute('href', '/conversations')
    expect(within(nav).getByRole('link', { name: 'My CV' })).toHaveAttribute('href', '/profile')
    expect(sidebar()).toContainElement(nav)
    expect(within(sidebar()).getByText('Job Hunt CRM')).toBeInTheDocument()
  })

  it('pins Settings at the bottom, after every module', () => {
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
    for (const link of moduleLinks(nav)) {
      expect(link.querySelector('svg[aria-hidden="true"]')).not.toBeNull()
    }
  })

  it('names the new-opportunities badge in words, not as a bare number', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        jsonResponse(String(url).includes('/opportunities/summary/') ? { counts: { new: 513 } } : notificationList([])),
      ),
    )
    renderLayout()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    const link = await within(nav).findByRole('link', { name: 'Job search, 513 new opportunities' })
    // The visible number is decoration for sighted users; the hidden text is what is read.
    expect(within(link).getByText('513')).toHaveAttribute('aria-hidden', 'true')
  })

  it('translates the module names to Spanish', async () => {
    const { default: i18n } = await import('../../shared/i18n')
    await i18n.changeLanguage('es')
    renderLayout()
    const nav = screen.getByRole('navigation', { name: 'Principal' })
    const names = moduleLinks(nav).map((link) => link.textContent)
    expect(names).toEqual(['Inicio', 'Búsqueda', 'Red', 'Contenido', 'Asistente', 'Mi CV', 'Configuración'])
  })

  it.each([
    ['/', 'Home'],
    ['/metrics', 'Home'],
    ['/applications', 'Job search'],
    ['/applications/2', 'Job search'],
    ['/prospects/new', 'Job search'],
    ['/contacts/4', 'Network'],
    ['/cv-variants', 'My CV'],
    ['/settings', 'Settings'],
  ])('marks the module of %s as current', (path, module) => {
    renderLayout(path)
    const nav = screen.getByRole('navigation', { name: 'Main' })
    const current = moduleLinks(nav)
      .filter((link) => link.getAttribute('aria-current') === 'page')
      .map((link) => link.textContent)
    expect(current).toEqual([module])
  })

  it('keeps the quick actions in the top bar, outside the sidebar', () => {
    renderLayout()
    const topBar = screen.getByRole('banner')
    expect(within(topBar).getByRole('button', { name: /^Notifications/ })).toBeInTheDocument()
    expect(within(topBar).getByRole('group', { name: 'Language' })).toBeInTheDocument()
    expect(within(topBar).getByRole('button', { name: 'Dark mode' })).toBeInTheDocument()
    expect(within(topBar).getByRole('button', { name: 'Assistant' })).toBeInTheDocument()
    expect(within(topBar).queryByRole('navigation')).not.toBeInTheDocument()
  })
})

describe('Layout sub-module navigation', () => {
  const subNav = (module: string) => within(screen.getByRole('navigation', { name: 'Main' })).getByRole('list', { name: module })

  it('lists the sub-modules of the current module in the sidebar', () => {
    renderLayout('/applications')
    const tabs = subNav('Job search')
    expect(within(tabs).getAllByRole('link').map((link) => link.textContent)).toEqual(['Applications', 'Prospects', 'Opportunities', 'Dismissals'])
    expect(within(tabs).getByRole('link', { name: 'Applications' })).toHaveAttribute('aria-current', 'page')
    expect(within(tabs).getByRole('link', { name: 'Prospects' })).toHaveAttribute('href', '/prospects')
    expect(within(tabs).getByRole('link', { name: 'Opportunities' })).toHaveAttribute('href', '/opportunities')
  })

  it('does not repeat the module tabs above the page', () => {
    renderLayout('/applications')
    expect(within(screen.getByRole('main')).queryByRole('navigation')).not.toBeInTheDocument()
  })

  it('shows the dashboard and metrics entries on the home page', () => {
    renderLayout('/')
    const tabs = subNav('Home')
    expect(within(tabs).getByRole('link', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page')
    expect(within(tabs).getByRole('link', { name: 'Metrics' })).not.toHaveAttribute('aria-current')
  })

  it('switches sub-module from the sidebar', async () => {
    const user = userEvent.setup()
    const router = renderLayout('/companies')
    await user.click(within(subNav('Network')).getByRole('link', { name: 'Contacts' }))
    expect(router.state.location.pathname).toBe('/contacts')
    expect(await screen.findByText('contacts page')).toBeInTheDocument()
  })

  it('keeps the sub-module marked on its detail pages', () => {
    renderLayout('/applications/2')
    expect(within(subNav('Job search')).getByRole('link', { name: 'Applications' })).toHaveAttribute('aria-current', 'page')
  })

  it('lists no sub-modules for single-page modules', () => {
    renderLayout('/settings')
    expect(within(screen.getByRole('navigation', { name: 'Main' })).getAllByRole('list')).toHaveLength(2)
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
    await user.click(screen.getByRole('link', { name: 'Network' }))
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
