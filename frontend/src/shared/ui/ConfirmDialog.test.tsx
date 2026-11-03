import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { ConfirmDialog } from './ConfirmDialog'
import { useConfirm, type ConfirmOptions } from './useConfirm'

describe('ConfirmDialog', () => {
  function renderDialog(props: Partial<Parameters<typeof ConfirmDialog>[0]> = {}) {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    render(
      <>
        <button type="button">outside</button>
        <ConfirmDialog title="Delete this company?" message="This cannot be undone." onConfirm={onConfirm} onCancel={onCancel} {...props} />
      </>,
    )
    return { onConfirm, onCancel }
  }

  it('is an alert dialog labelled by its title and described by its message', () => {
    renderDialog()
    const dialog = screen.getByRole('alertdialog', { name: 'Delete this company?' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveAccessibleDescription('This cannot be undone.')
  })

  it('focuses Cancel first for destructive actions so Enter never deletes by accident', () => {
    renderDialog({ destructive: true })
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
  })

  it('styles the confirm button as destructive', () => {
    renderDialog({ destructive: true, confirmLabel: 'Delete' })
    expect(screen.getByRole('button', { name: 'Delete' }).className).toMatch(/btn-danger/)
  })

  it('confirms and cancels with its buttons', async () => {
    const user = userEvent.setup()
    const { onConfirm, onCancel } = renderDialog({ confirmLabel: 'Delete' })
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('cancels on Escape', async () => {
    const user = userEvent.setup()
    const { onCancel } = renderDialog()
    await user.keyboard('{Escape}')
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('traps focus inside the dialog', async () => {
    const user = userEvent.setup()
    renderDialog({ confirmLabel: 'Delete', destructive: true })
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: 'Delete' })).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
    expect(screen.getByRole('button', { name: 'outside', hidden: true })).not.toHaveFocus()
  })

  it('shows the pending state and ignores Escape and clicks while pending', async () => {
    const user = userEvent.setup()
    const { onConfirm, onCancel } = renderDialog({ pending: true, confirmLabel: 'Delete' })
    const busy = screen.getByRole('button', { name: 'Working…' })
    expect(busy).toBeDisabled()
    expect(screen.getByRole('alertdialog')).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    await user.keyboard('{Escape}')
    expect(onCancel).not.toHaveBeenCalled()
    expect(onConfirm).not.toHaveBeenCalled()
  })
})

function Harness({ options, onResult }: { options: ConfirmOptions; onResult: (ok: boolean) => void }) {
  const { confirm, confirmDialog } = useConfirm()
  const [label, setLabel] = useState('idle')
  return (
    <>
      <button
        type="button"
        onClick={async () => {
          const ok = await confirm(options)
          setLabel(ok ? 'confirmed' : 'cancelled')
          onResult(ok)
        }}
      >
        Remove
      </button>
      <p>{label}</p>
      {confirmDialog}
    </>
  )
}

describe('useConfirm', () => {
  it('resolves true when confirmed and closes the dialog', async () => {
    const user = userEvent.setup()
    const onResult = vi.fn()
    render(<Harness options={{ title: 'Delete it?', confirmLabel: 'Delete', destructive: true }} onResult={onResult} />)
    await user.click(screen.getByRole('button', { name: 'Remove' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(true))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('resolves false when cancelled and returns focus to the trigger', async () => {
    const user = userEvent.setup()
    const onResult = vi.fn()
    render(<Harness options={{ title: 'Delete it?' }} onResult={onResult} />)
    await user.click(screen.getByRole('button', { name: 'Remove' }))
    await user.keyboard('{Escape}')
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(false))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove' })).toHaveFocus()
  })

  it('stays open and pending while onConfirm runs, then closes when it succeeds', async () => {
    const user = userEvent.setup()
    let finish!: () => void
    const onConfirm = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)))
    const onResult = vi.fn()
    render(<Harness options={{ title: 'Delete it?', confirmLabel: 'Delete', onConfirm }} onResult={onResult} />)
    await user.click(screen.getByRole('button', { name: 'Remove' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Working…' })).toBeDisabled()
    finish()
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(onResult).toHaveBeenCalledWith(true)
  })

  it('stays open after a failed onConfirm so the user can retry or cancel', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn().mockRejectedValueOnce(new Error('nope')).mockResolvedValueOnce(undefined)
    const onResult = vi.fn()
    render(<Harness options={{ title: 'Delete it?', confirmLabel: 'Delete', onConfirm }} onResult={onResult} />)
    await user.click(screen.getByRole('button', { name: 'Remove' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled())
    expect(onResult).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(true))
  })
})
