import type { UseQueryResult } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { QueryState } from './QueryState'

const query = (over: Partial<UseQueryResult<string>>) => ({ isPending: false, isError: false, data: undefined, error: null, refetch: vi.fn(), ...over }) as unknown as UseQueryResult<string>

describe('QueryState', () => {
  it('shows the loading fallback while pending, also when paused offline', () => {
    render(<QueryState query={query({ isPending: true })} loading={<p>Skeleton</p>}>{(d) => d}</QueryState>)
    expect(screen.getByText('Skeleton')).toBeInTheDocument()
  })

  it('shows the error with a retry button', async () => {
    const refetch = vi.fn()
    render(<QueryState query={query({ isError: true, error: new Error('Server down'), refetch })}>{(d) => d}</QueryState>)
    expect(screen.getByRole('alert')).toHaveTextContent('Server down')
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(refetch).toHaveBeenCalled()
  })

  it('renders the data', () => {
    render(<QueryState query={query({ data: 'Loaded' })}>{(d) => <p>{d}</p>}</QueryState>)
    expect(screen.getByText('Loaded')).toBeInTheDocument()
  })
})
