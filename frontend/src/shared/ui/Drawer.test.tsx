import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { Drawer } from './Drawer'
import { Modal } from './Modal'

function Harness({ onClose }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false)
  const close = () => {
    onClose?.()
    setOpen(false)
  }
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      {open && (
        <Drawer title="Edit experience" onClose={close} footer={<button type="button">Save</button>}>
          <label>
            Role
            <input />
          </label>
        </Drawer>
      )}
    </>
  )
}

describe('Drawer', () => {
  it('is a modal dialog labelled by its title that takes the focus', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByRole('button', { name: 'Open' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit experience' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toContainElement(document.activeElement as HTMLElement)
  })

  it('closes on Escape and gives the focus back to the opener', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<Harness onClose={onClose} />)
    await user.click(screen.getByRole('button', { name: 'Open' }))
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open' })).toHaveFocus()
  })

  it('closes with its close button', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByRole('button', { name: 'Open' }))
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('traps the focus inside', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByRole('button', { name: 'Open' }))
    const dialog = screen.getByRole('dialog')
    for (let i = 0; i < 5; i++) {
      await user.tab()
      expect(dialog).toContainElement(document.activeElement as HTMLElement)
    }
  })
})

describe('Drawer with a nested dialog', () => {
  function Nested() {
    const [drawer, setDrawer] = useState(false)
    const [modal, setModal] = useState(false)
    const [rowGone, setRowGone] = useState(false)
    const closeBoth = () => {
      setRowGone(true)
      setModal(false)
      setDrawer(false)
    }
    return (
      <>
        <h2 tabIndex={-1} id="fallback">
          Section
        </h2>
        {!rowGone && (
          <button type="button" onClick={() => setDrawer(true)}>
            Row
          </button>
        )}
        {drawer && (
          <Drawer title="Edit" onClose={() => setDrawer(false)} returnFocus={() => document.getElementById('fallback')}>
            <button type="button" onClick={() => setModal(true)}>
              Delete entry
            </button>
            {modal && (
              <Modal title="Delete?" onClose={() => setModal(false)}>
                <button type="button" onClick={closeBoth}>
                  Confirm
                </button>
              </Modal>
            )}
          </Drawer>
        )}
      </>
    )
  }

  it('unlocks the page scroll and moves the focus to the fallback when both close and the opener is gone', async () => {
    const user = userEvent.setup()
    render(<Nested />)
    await user.click(screen.getByRole('button', { name: 'Row' }))
    await user.click(screen.getByRole('button', { name: 'Delete entry' }))
    expect(document.body.style.overflow).toBe('hidden')
    await user.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.body.style.overflow).toBe('')
    expect(screen.getByRole('heading', { name: 'Section' })).toHaveFocus()
  })

  it('keeps the page locked while the outer dialog stays open', async () => {
    const user = userEvent.setup()
    render(<Nested />)
    await user.click(screen.getByRole('button', { name: 'Row' }))
    await user.click(screen.getByRole('button', { name: 'Delete entry' }))
    await user.keyboard('{Escape}')
    expect(screen.getByRole('dialog', { name: 'Edit' })).toBeInTheDocument()
    expect(document.body.style.overflow).toBe('hidden')
    expect(screen.getByRole('button', { name: 'Delete entry' })).toHaveFocus()
  })
})
