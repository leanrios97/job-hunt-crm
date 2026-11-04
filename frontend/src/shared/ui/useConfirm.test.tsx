import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { useConfirm } from './useConfirm'

function Asker({ onResult }: { onResult: (ok: boolean) => void }) {
  const { confirm, confirmDialog } = useConfirm()
  return (
    <>
      <button type="button" onClick={() => void confirm({ title: 'Sure?' }).then(onResult)}>
        ask
      </button>
      {confirmDialog}
    </>
  )
}

describe('useConfirm', () => {
  it('resolves a pending confirmation as cancelled when the component unmounts', async () => {
    const user = userEvent.setup()
    const results: boolean[] = []
    const { unmount } = render(<Asker onResult={(ok) => results.push(ok)} />)
    await user.click(screen.getByRole('button', { name: 'ask' }))
    expect(screen.getByRole('alertdialog', { name: 'Sure?' })).toBeInTheDocument()
    unmount()
    await Promise.resolve()
    expect(results).toEqual([false])
  })
})
