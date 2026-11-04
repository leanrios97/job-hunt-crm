import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHUNK_RELOAD_KEY } from './chunkReload'
import { RouteError } from './RouteError'

function renderFailing(error: Error, reload = vi.fn(), online = () => true) {
  const router = createMemoryRouter([
    {
      path: '/',
      errorElement: <RouteError reload={reload} online={online} />,
      lazy: async () => {
        throw error
      },
    },
  ])
  render(<RouterProvider router={router} />)
  return reload
}

beforeEach(() => {
  sessionStorage.clear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => vi.restoreAllMocks())

describe('RouteError', () => {
  it('shows a friendly, localized message with a Reload button', async () => {
    const reload = renderFailing(new Error('boom'))
    expect(await screen.findByRole('heading', { name: 'Something went wrong' })).toBeInTheDocument()
    expect(screen.getByText('This page could not be shown. Reload to try again.')).toBeInTheDocument()
    expect(screen.queryByText('boom')).not.toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Reload' }))
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('reloads once by itself when a page chunk is gone after a deploy', async () => {
    const reload = renderFailing(new TypeError('Failed to fetch dynamically imported module: /assets/Page-1.js'))
    expect(await screen.findByText('A new version of the app is available. Reload to use it.')).toBeInTheDocument()
    expect(reload).toHaveBeenCalledTimes(1)
    expect(sessionStorage.getItem(CHUNK_RELOAD_KEY)).not.toBeNull()
  })

  it('does not reload by itself again right after an automatic reload', async () => {
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()))
    const reload = renderFailing(new TypeError('Failed to fetch dynamically imported module: /assets/Page-1.js'))
    expect(await screen.findByRole('button', { name: 'Reload' })).toBeInTheDocument()
    expect(reload).not.toHaveBeenCalled()
  })

  it('offers a way back to the dashboard', async () => {
    renderFailing(new Error('boom'))
    expect(await screen.findByRole('link', { name: 'Go home' })).toHaveAttribute('href', '/')
  })

  it('does not reload by itself while offline, and says so', async () => {
    const reload = renderFailing(new TypeError('Failed to fetch dynamically imported module: /assets/Page-1.js'), vi.fn(), () => false)
    expect(await screen.findByText('You seem to be offline. Reconnect, then reload the page.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument()
    expect(reload).not.toHaveBeenCalled()
    expect(sessionStorage.getItem(CHUNK_RELOAD_KEY)).toBeNull()
  })

  it('drops the offline message once the connection is back', async () => {
    let connected = false
    renderFailing(new TypeError('Failed to fetch dynamically imported module: /assets/Page-1.js'), vi.fn(), () => connected)
    expect(await screen.findByText('You seem to be offline. Reconnect, then reload the page.')).toBeInTheDocument()
    connected = true
    act(() => {
      window.dispatchEvent(new Event('online'))
    })
    expect(screen.getByText('A new version of the app is available. Reload to use it.')).toBeInTheDocument()
  })

  it('speaks Spanish too', async () => {
    const { default: i18n } = await import('../shared/i18n')
    await i18n.changeLanguage('es')
    renderFailing(new Error('boom'))
    expect(await screen.findByRole('heading', { name: 'Algo salió mal' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Recargar' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ir al inicio' })).toBeInTheDocument()
  })
})
