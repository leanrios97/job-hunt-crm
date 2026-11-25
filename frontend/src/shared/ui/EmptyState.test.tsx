import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { EmptyState } from './EmptyState'

describe('EmptyState', () => {
  it('shows a heading, an explanation and the primary action', () => {
    render(<EmptyState title="No variants yet" action={<button type="button">Create a variant</button>}>Tailor your CV per role.</EmptyState>)
    expect(screen.getByRole('heading', { name: 'No variants yet' })).toBeInTheDocument()
    expect(screen.getByText('Tailor your CV per role.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create a variant' })).toBeInTheDocument()
  })
})
