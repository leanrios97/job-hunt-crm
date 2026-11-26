import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import { FilterBar, type FilterChip } from './FilterBar'

const search = { value: '', onChange: () => {} }

const chip = (key: string, label: string, value: string, onRemove = vi.fn()): FilterChip => ({ key, label, value, onRemove })

describe('FilterBar', () => {
  it('folds the filter fields behind a toggle that reports whether it is expanded', async () => {
    const user = userEvent.setup()
    render(
      <FilterBar search={search}>
        <label>
          Status
          <input />
        </label>
      </FilterBar>,
    )
    const toggle = screen.getByRole('button', { name: 'Filters' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByLabelText('Status')).toBeNull()

    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByLabelText('Status')).toBeInTheDocument()
    expect(document.getElementById(toggle.getAttribute('aria-controls') ?? '')).toContainElement(screen.getByLabelText('Status'))

    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByLabelText('Status')).toBeNull()
  })

  it('has no toggle without filter fields', () => {
    render(<FilterBar search={search} />)
    expect(screen.queryByRole('button', { name: /filters/i })).toBeNull()
  })

  it('shows each active filter as a chip and counts them on the toggle', () => {
    render(
      <FilterBar search={search} chips={[chip('status', 'Status', 'Open'), chip('city', 'City', 'Madrid')]}>
        <input aria-label="Status" />
      </FilterBar>,
    )
    const chips = within(screen.getByRole('list', { name: 'Active filters' })).getAllByRole('listitem')
    expect(chips.map((c) => c.textContent)).toEqual(['Status: Open', 'City: Madrid'])
    expect(screen.getByRole('button', { name: 'Filters, 2 active' })).toBeInTheDocument()
  })

  it.each(['en', 'es'])('names the counted toggle starting with its visible label (%s)', async (lang) => {
    await act(() => i18n.changeLanguage(lang))
    render(
      <FilterBar search={search} chips={[chip('status', 'Status', 'Open')]}>
        <input aria-label="Status" />
      </FilterBar>,
    )
    const visible = i18n.t('common.filterBar.toggle')
    const toggle = screen.getByRole('button', { name: new RegExp(`^${visible}\\b`) })
    expect(toggle).toHaveTextContent(visible)
  })

  it('removes a filter from its chip', async () => {
    const user = userEvent.setup()
    const onRemove = vi.fn()
    render(<FilterBar search={search} chips={[chip('status', 'Status', 'Open', onRemove)]} />)
    await user.click(screen.getByRole('button', { name: 'Remove filter Status: Open' }))
    expect(onRemove).toHaveBeenCalledTimes(1)
  })

  it('shows the clear button only when it can clear', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<FilterBar search={search} />)
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull()

    const onClear = vi.fn()
    rerender(<FilterBar search={search} onClear={onClear} />)
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(onClear).toHaveBeenCalledTimes(1)
  })

  it('reports what is typed in the search', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<FilterBar search={{ value: '', onChange, label: 'Search companies' }} />)
    await user.type(screen.getByRole('searchbox', { name: 'Search companies' }), 'a')
    expect(onChange).toHaveBeenCalledWith('a')
  })
})
