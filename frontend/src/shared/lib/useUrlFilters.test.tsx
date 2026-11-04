import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, useSearchParams } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useDebouncedFilter, useUrlFilters } from './useUrlFilters'

function setup(url: string) {
  const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter>
  return renderHook(
    () => {
      const [params] = useSearchParams()
      const filters = useUrlFilters({ keys: ['search', 'company', 'ordering', 'page'], lists: ['status'], keep: ['view'] })
      return { ...filters, query: params.toString() }
    },
    { wrapper },
  )
}

describe('useUrlFilters', () => {
  it('reads single values and repeated or comma-separated lists from the URL', () => {
    const { result } = setup('/x?search=acme&status=applied,offer&status=hired')
    expect(result.current.filters).toEqual({ search: 'acme', company: '', ordering: '', page: '', status: ['applied', 'offer', 'hired'] })
  })

  it('writes a change back, dropping empty values and going back to the first page', () => {
    const { result } = setup('/x?search=acme&page=3')
    act(() => result.current.update({ company: '7', status: ['offer', 'hired'] }))
    expect(result.current.query).toBe('search=acme&company=7&status=offer&status=hired')
  })

  it('keeps the listed non-filter params (e.g. the view) on every change', () => {
    const { result } = setup('/x?view=board&search=acme')
    act(() => result.current.update({ search: '' }))
    expect(result.current.query).toBe('view=board')
  })

  it('clears every filter except the preserved ones', () => {
    const { result } = setup('/x?search=acme&status=offer&ordering=-applied_at&view=board')
    act(() => result.current.reset(['ordering']))
    expect(result.current.query).toBe('ordering=-applied_at&view=board')
  })

  it('tells whether any filter is set, ignoring the given keys', () => {
    expect(setup('/x?ordering=name').result.current.isFiltered(['ordering'])).toBe(false)
    expect(setup('/x?status=offer').result.current.isFiltered(['ordering'])).toBe(true)
  })
})

describe('useDebouncedFilter', () => {
  afterEach(() => vi.useRealTimers())

  it('updates the field at once and commits only after typing pauses', () => {
    vi.useFakeTimers()
    const commit = vi.fn()
    const { result } = renderHook(() => useDebouncedFilter('', commit))
    act(() => result.current[1]('ac'))
    act(() => vi.advanceTimersByTime(200))
    act(() => result.current[1]('acme'))
    expect(result.current[0]).toBe('acme')
    act(() => vi.advanceTimersByTime(299))
    expect(commit).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(1))
    expect(commit).toHaveBeenCalledExactlyOnceWith('acme')
  })

  it('does not commit the value the URL already has', () => {
    vi.useFakeTimers()
    const commit = vi.fn()
    renderHook(() => useDebouncedFilter('acme', commit))
    act(() => vi.advanceTimersByTime(1000))
    expect(commit).not.toHaveBeenCalled()
  })
})
