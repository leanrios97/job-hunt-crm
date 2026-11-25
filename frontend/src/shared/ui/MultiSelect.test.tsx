import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { MultiSelect } from './MultiSelect'

const options = [
  { value: 'applied', label: 'Applied' },
  { value: 'offer', label: 'Offer' },
]

describe('MultiSelect', () => {
  it('summarizes the current selection', () => {
    render(<MultiSelect label="Status" options={options} value={['offer']} onChange={() => {}} />)
    expect(screen.getByText('Offer')).toBeInTheDocument()
  })

  it('adds and removes values when toggled', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<MultiSelect label="Status" options={options} value={['offer']} onChange={onChange} />)

    await user.click(screen.getByRole('button', { name: /status/i }))
    await user.click(screen.getByRole('checkbox', { name: 'Applied' }))
    expect(onChange).toHaveBeenLastCalledWith(['offer', 'applied'])

    await user.click(screen.getByRole('checkbox', { name: 'Offer' }))
    expect(onChange).toHaveBeenLastCalledWith([])
  })

  it('announces a popup, shows a custom summary, and closes on Escape and on an outside click', async () => {
    const user = userEvent.setup()
    render(
      <div>
        <MultiSelect label="Status" options={options} value={[]} onChange={() => {}} summary="Everything" />
        <button type="button">outside</button>
      </div>,
    )
    const button = screen.getByRole('button', { name: 'Status: Everything' })
    expect(button).toHaveAttribute('aria-haspopup', 'true')
    expect(button).toHaveAttribute('aria-expanded', 'false')
    await user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('group', { name: 'Status' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(button).toHaveAttribute('aria-expanded', 'false')
    await user.click(button)
    await user.click(screen.getByRole('button', { name: 'outside' }))
    expect(screen.queryByRole('group', { name: 'Status' })).not.toBeInTheDocument()
  })

  it('returns the focus to the trigger when Escape closes the panel', async () => {
    const user = userEvent.setup()
    render(<MultiSelect label="Status" options={options} value={[]} onChange={() => {}} />)
    const trigger = screen.getByRole('button', { name: /status/i })
    await user.click(trigger)
    await user.click(screen.getByRole('checkbox', { name: 'Applied' }))
    expect(screen.getByRole('checkbox', { name: 'Applied' })).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('group', { name: 'Status' })).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  it('does not steal the focus when an outside click closes it', async () => {
    const user = userEvent.setup()
    render(
      <div>
        <MultiSelect label="Status" options={options} value={[]} onChange={() => {}} />
        <button type="button">outside</button>
      </div>,
    )
    await user.click(screen.getByRole('button', { name: /status/i }))
    await user.click(screen.getByRole('button', { name: 'outside' }))
    expect(screen.getByRole('button', { name: 'outside' })).toHaveFocus()
  })

  it('keeps a minimum selection: the last checked option is disabled, with the reason shown', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<MultiSelect label="Search in" options={options} value={['offer']} onChange={onChange} minSelected={1} hint="Keep one selected." />)
    await user.click(screen.getByRole('button', { name: /search in/i }))
    expect(screen.getByRole('checkbox', { name: 'Offer' })).toBeDisabled()
    expect(screen.getByRole('checkbox', { name: 'Applied' })).toBeEnabled()
    expect(screen.getByText('Keep one selected.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Clear selection' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'Applied' }))
    expect(onChange).toHaveBeenLastCalledWith(['offer', 'applied'])
  })

  it('can disable the whole control while busy', () => {
    render(<MultiSelect label="Status" options={options} value={[]} onChange={() => {}} disabled />)
    expect(screen.getByRole('button', { name: /status/i })).toBeDisabled()
  })
})
