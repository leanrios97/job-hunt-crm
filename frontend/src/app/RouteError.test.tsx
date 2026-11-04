import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHUNK_RELOAD_KEY } from './chunkReload'
import { RouteError } from './RouteError'

function renderFailing(error: Error, reload = vi.fn()) {
  const router = createMemoryRouter([
    {
      path: '/',
      errorElement: <RouteError reload={reload} />,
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

  it('speaks Spanish too', async () => {
    const { default: i18n } = await import('../shared/i18n')
    await i18n.changeLanguage('es')
    renderFailing(new Error('boom'))
    expect(await screen.findByRole('heading', { name: 'Algo salió mal' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Recargar' })).toBeInTheDocument()
  })
})
