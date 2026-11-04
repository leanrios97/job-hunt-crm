import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LazyBoard } from './LazyBoard'

const chunkError = () => new TypeError('Failed to fetch dynamically imported module: /assets/ApplicationsBoard-1.js')
const Board = () => <p>the board</p>

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}))
afterEach(() => vi.restoreAllMocks())

describe('LazyBoard', () => {
  it('offers the table when the board chunk fails, keeping the page alive', async () => {
    const onSwitchToTable = vi.fn()
    render(<LazyBoard filters={{}} onSwitchToTable={onSwitchToTable} load={() => Promise.reject(chunkError())} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('The board could not be loaded.')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Switch to table' }))
    expect(onSwitchToTable).toHaveBeenCalledTimes(1)
  })

  it('imports the chunk again on retry instead of reusing the failed one', async () => {
    const load = vi.fn().mockRejectedValueOnce(chunkError()).mockResolvedValue({ default: Board })
    render(<LazyBoard filters={{}} onSwitchToTable={vi.fn()} load={load} />)
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('the board')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(load).toHaveBeenCalledTimes(2)
  })
})
