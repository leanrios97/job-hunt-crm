import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from './Toaster'
import { toastStore } from './toastStore'
import { useToast } from './useToast'

afterEach(() => {
  act(() => toastStore.clear())
  vi.useRealTimers()
})

describe('Toaster', () => {
  it('shows a repeated toast once with its count', () => {
    render(<Toaster />)
    act(() => {
      toastStore.show('error', 'Offline')
      toastStore.show('error', 'Offline')
    })
    const alert = screen.getByRole('alert')
    expect(within(alert).getAllByRole('listitem')).toHaveLength(1)
    expect(alert).toHaveTextContent('Offline×2(shown 2 times)')
  })

  it('announces successes politely and errors assertively', () => {
    render(<Toaster />)
    act(() => {
      toastStore.show('success', 'Company saved.')
      toastStore.show('error', 'Could not delete.')
    })
    const polite = screen.getByRole('status')
    expect(polite).toHaveAttribute('aria-live', 'polite')
    expect(within(polite).getByText('Company saved.')).toBeInTheDocument()
    const assertive = screen.getByRole('alert')
    expect(assertive).toHaveAttribute('aria-live', 'assertive')
    expect(within(assertive).getByText('Could not delete.')).toBeInTheDocument()
  })

  it('keeps both live regions mounted while empty so new toasts are announced', () => {
    render(<Toaster />)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
  })

  it('dismisses a toast with its close button', async () => {
    const user = userEvent.setup()
    render(<Toaster />)
    act(() => {
      toastStore.show('success', 'Company saved.')
    })
    await user.click(screen.getByRole('button', { name: 'Dismiss notification' }))
    expect(screen.queryByText('Company saved.')).not.toBeInTheDocument()
  })

  it('auto-dismisses after a while', () => {
    vi.useFakeTimers()
    render(<Toaster />)
    act(() => {
      toastStore.show('success', 'Company saved.')
    })
    expect(screen.getByText('Company saved.')).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(10_000))
    expect(screen.queryByText('Company saved.')).not.toBeInTheDocument()
  })

  it('stacks toasts bottom-center, clear of the content edges, and only animates when motion is allowed', () => {
    render(<Toaster />)
    act(() => {
      toastStore.show('success', 'One')
    })
    const container = screen.getByTestId('toaster')
    expect(container.className).toMatch(/bottom-/)
    expect(container.className).toContain('left-1/2')
    // Animations are gated by `motion-safe:` so prefers-reduced-motion disables them.
    const toast = screen.getByText('One').closest('[data-toast]')!
    expect(toast.className).toMatch(/motion-safe:/)
    expect(toast.className).not.toMatch(/(^|\s)(animate|transition)-/)
  })

  it('exposes the toast API through useToast', async () => {
    function Button() {
      const toast = useToast()
      return (
        <button type="button" onClick={() => toast.success('Done!')}>
          go
        </button>
      )
    }
    const user = userEvent.setup()
    render(
      <>
        <Button />
        <Toaster />
      </>,
    )
    await user.click(screen.getByRole('button', { name: 'go' }))
    expect(within(screen.getByRole('status')).getByText('Done!')).toBeInTheDocument()
  })

  it('translates the dismiss label to Spanish', async () => {
    const { default: i18n } = await import('../i18n')
    await i18n.changeLanguage('es')
    render(<Toaster />)
    act(() => {
      toastStore.show('success', 'Listo')
    })
    expect(screen.getByRole('button', { name: 'Cerrar notificación' })).toBeInTheDocument()
  })
})
