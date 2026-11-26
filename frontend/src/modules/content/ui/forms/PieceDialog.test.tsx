import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { paginated } from '../../../../test/fixtures'
import type { Piece } from '../../model/types'
import { makePiece, makeTopic, mockApi, renderContent } from '../../testing'
import { PieceDialog } from './PieceDialog'
import { chooseOption, optionLabels } from '../../../../test/select'

const stubs = {
  'GET /api/content/topics/': paginated([makeTopic({ id: 2, name: 'n8n' })]),
  'POST /api/content/pieces/': makePiece(),
  'PATCH /api/content/pieces/5/': makePiece({ id: 5 }),
}

describe('PieceDialog format', () => {
  it('offers Reel and Foto, with Reel selected by default', async () => {
    mockApi(stubs)
    renderContent(<PieceDialog projectId={1} onClose={() => {}} />)
    const select = within(await screen.findByRole('dialog')).getByLabelText('Formato')
    expect(select).toHaveValue('reel')
    expect(select).not.toHaveValue('')
    expect(await optionLabels(userEvent.setup(), select)).toEqual(['Reel', 'Foto'])
  })

  it('creates a piece as reel unless another format is chosen', async () => {
    const api = mockApi(stubs)
    const user = userEvent.setup()
    renderContent(<PieceDialog projectId={1} onClose={() => {}} />)
    const dialog = within(await screen.findByRole('dialog'))
    await user.type(dialog.getByLabelText('Título'), 'Mi pieza')
    await user.click(dialog.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(api.writes()).toHaveLength(1))
    expect(api.writes()[0].body).toMatchObject({ project: 1, title: 'Mi pieza', format: 'reel' })
  })

  it('sends the chosen format', async () => {
    const api = mockApi(stubs)
    const user = userEvent.setup()
    renderContent(<PieceDialog projectId={1} onClose={() => {}} />)
    const dialog = within(await screen.findByRole('dialog'))
    await user.type(dialog.getByLabelText('Título'), 'Mi foto')
    await chooseOption(user, dialog.getByLabelText('Formato'), 'Foto')
    await user.click(dialog.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(api.writes()).toHaveLength(1))
    expect(api.writes()[0].body).toMatchObject({ format: 'photo' })
  })

  it('starts from the format of the edited piece', async () => {
    const api = mockApi(stubs)
    const user = userEvent.setup()
    const piece = makePiece({ id: 5, format: 'photo' }) as unknown as Piece
    renderContent(<PieceDialog projectId={1} piece={piece} onClose={() => {}} />)
    const dialog = within(await screen.findByRole('dialog'))
    expect(dialog.getByLabelText('Formato')).toHaveValue('photo')
    await user.click(dialog.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(api.writes()).toHaveLength(1))
    expect(api.writes()[0]).toMatchObject({ method: 'PATCH', body: { format: 'photo' } })
  })
})
