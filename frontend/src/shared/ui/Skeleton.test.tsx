import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CardSkeleton, DetailSkeleton, Skeleton, SkeletonRegion, TableSkeleton } from './Skeleton'

describe('Skeleton', () => {
  it('is a decorative block hidden from assistive tech', () => {
    const { container } = render(<Skeleton className="h-4 w-20" />)
    const block = container.firstElementChild!
    expect(block).toHaveAttribute('aria-hidden', 'true')
    expect(block.className).toContain('h-4 w-20')
  })

  it('only pulses when the user allows motion', () => {
    const { container } = render(<Skeleton />)
    const className = container.firstElementChild!.className
    expect(className).toMatch(/motion-safe:animate-pulse/)
    expect(className).not.toMatch(/(^|\s)animate-pulse/)
  })
})

describe('SkeletonRegion', () => {
  it('marks the container busy and announces a visually hidden loading label', () => {
    render(
      <SkeletonRegion>
        <Skeleton />
      </SkeletonRegion>,
    )
    const region = screen.getByTestId('skeleton')
    expect(region).toHaveAttribute('aria-busy', 'true')
    const label = screen.getByRole('status')
    expect(label).toHaveTextContent('Loading…')
    expect(label).toHaveClass('sr-only')
    expect(region).toContainElement(label)
  })

  it('accepts a custom label', () => {
    render(<SkeletonRegion label="Loading applications…" />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading applications…')
  })
})

describe('page-shaped skeletons', () => {
  it('TableSkeleton draws a header and the requested rows and columns', () => {
    render(<TableSkeleton rows={3} columns={5} />)
    expect(screen.getByTestId('skeleton')).toHaveAttribute('aria-busy', 'true')
    const rows = screen.getAllByTestId('skeleton-row')
    expect(rows).toHaveLength(3)
    expect(rows[0].children).toHaveLength(5)
    expect(screen.getByRole('status')).toHaveTextContent('Loading…')
  })

  it('DetailSkeleton is a busy region shaped like a detail page', () => {
    render(<DetailSkeleton />)
    expect(screen.getByTestId('skeleton')).toHaveAttribute('aria-busy', 'true')
    expect(screen.getAllByTestId('skeleton-card').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByRole('status')).toHaveTextContent('Loading…')
  })

  it('CardSkeleton draws the requested number of cards', () => {
    render(<CardSkeleton count={4} />)
    expect(screen.getAllByTestId('skeleton-card')).toHaveLength(4)
    expect(screen.getByTestId('skeleton')).toHaveAttribute('aria-busy', 'true')
  })

  it('translates the loading label to Spanish', async () => {
    const { default: i18n } = await import('../i18n')
    await i18n.changeLanguage('es')
    render(<CardSkeleton />)
    expect(screen.getByRole('status')).toHaveTextContent('Cargando…')
  })
})
