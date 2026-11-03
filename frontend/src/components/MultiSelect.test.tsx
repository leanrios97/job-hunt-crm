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
})
