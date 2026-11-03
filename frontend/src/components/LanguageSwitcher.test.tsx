import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { STORAGE_KEY } from '../i18n'
import { jsonResponse, notificationList } from '../test/fixtures'
import { Layout } from './Layout'

function renderLayout() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter([{ path: '/', element: <Layout />, children: [{ index: true, element: <p>home</p> }] }])
  return render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

// The navbar also hosts the notification bell, which polls the API.
beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => jsonResponse(notificationList([]))),
  )
})

afterEach(() => vi.unstubAllGlobals())
describe('LanguageSwitcher', () => {
  it('switches the navigation between English and Spanish and persists the choice', async () => {
    const user = userEvent.setup()
    renderLayout()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(nav).toHaveTextContent('Applications')
    expect(screen.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: 'Español' }))
    expect(await screen.findByRole('link', { name: 'Postulaciones' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Variantes de CV' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Español' })).toHaveAttribute('aria-pressed', 'true')
    expect(localStorage.getItem(STORAGE_KEY)).toBe('es')
    expect(document.documentElement.lang).toBe('es-AR')

    await user.click(screen.getByRole('button', { name: 'English' }))
    expect(await screen.findByRole('link', { name: 'Applications' })).toBeInTheDocument()
    expect(localStorage.getItem(STORAGE_KEY)).toBe('en')
  })

  it('renders SVG flags instead of emoji', () => {
    renderLayout()
    const button = screen.getByRole('button', { name: 'Español' })
    expect(button.querySelector('svg')).not.toBeNull()
    expect(button.textContent).not.toMatch(/\u{1F1E6}/u)
  })
})
