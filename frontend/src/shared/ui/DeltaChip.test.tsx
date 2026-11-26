import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { DeltaChip } from './DeltaChip'

describe('DeltaChip', () => {
  it.each([-0.04, 0.04])('renders %s as a neutral 0.0 pp', (points) => {
    const { container } = render(<DeltaChip points={points} />)
    const chip = container.firstElementChild as HTMLElement
    expect(chip).toHaveTextContent('▬')
    expect(chip).toHaveTextContent('0.0 pp')
    expect(chip).not.toHaveTextContent('▼')
    expect(chip).not.toHaveTextContent('▲')
    expect(chip).not.toHaveTextContent('-0.0')
    expect(chip.className).toContain('bg-surface-2')
  })

  it('still shows the down arrow for a real decrease', () => {
    const { container } = render(<DeltaChip points={-0.3} />)
    const chip = container.firstElementChild as HTMLElement
    expect(chip).toHaveTextContent('▼')
    expect(chip).toHaveTextContent('-0.3 pp')
    expect(chip.className).toContain('bg-danger-soft')
  })

  it('shows the up arrow for a real increase', () => {
    render(<DeltaChip points={2.5} />)
    expect(screen.getByText(/\+2\.5 pp/)).toHaveTextContent('▲')
  })
})
