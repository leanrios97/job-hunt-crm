import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { OverflowMenu } from './OverflowMenu'

function renderMenu() {
  const onEdit = vi.fn()
  const onDelete = vi.fn()
  render(
    <OverflowMenu
      label="Actions for Acme"
      items={[
        { label: 'Edit', onSelect: onEdit },
        { label: 'Move up', onSelect: vi.fn(), disabled: true },
        { label: 'Delete', onSelect: onDelete, destructive: true },
      ]}
    />,
  )
  return { onEdit, onDelete }
}

describe('OverflowMenu', () => {
  it('opens a menu from its labelled button and focuses the first enabled item', async () => {
    const user = userEvent.setup()
    renderMenu()
    const trigger = screen.getByRole('button', { name: 'Actions for Acme' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await user.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('menuitem', { name: 'Edit' })).toHaveFocus()
  })

  it('moves with the arrow keys, skipping disabled items', async () => {
    const user = userEvent.setup()
    renderMenu()
    await user.click(screen.getByRole('button', { name: 'Actions for Acme' }))
    await user.keyboard('{ArrowDown}')
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    expect(screen.getByRole('menuitem', { name: 'Edit' })).toHaveFocus()
  })

  it('runs the chosen item, closes and returns the focus to the button', async () => {
    const user = userEvent.setup()
    const { onDelete } = renderMenu()
    await user.click(screen.getByRole('button', { name: 'Actions for Acme' }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    expect(onDelete).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Actions for Acme' })).toHaveFocus()
  })

  it('closes on Escape', async () => {
    const user = userEvent.setup()
    renderMenu()
    await user.click(screen.getByRole('button', { name: 'Actions for Acme' }))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Actions for Acme' })).toHaveFocus()
  })
})
