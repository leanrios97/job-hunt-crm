import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { paginated } from '../../../../test/fixtures'
import type { Piece, PlatformVariant } from '../../model/types'
import { makeAccount, makePiece, makeVariant, mockApi, renderContent } from '../../testing'
import { VariantDialog } from './VariantDialog'
import { chooseOption, waitForOption } from '../../../../test/select'

const piece = makePiece({ id: 5, project: 1 }) as unknown as Piece
const accounts = { 'GET /api/content/accounts/': paginated([makeAccount({ id: 3, platform: 'instagram', handle: '@demo_user' })]) }

const renderDialog = (variant?: PlatformVariant) => renderContent(<VariantDialog piece={piece} variant={variant} onClose={vi.fn()} />)
const json = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

async function pickAccount(user: ReturnType<typeof userEvent.setup>) {
  const select = await screen.findByLabelText('Cuenta')
  await waitForOption(user, select, 'Instagram · @demo_user')
  await chooseOption(user, select, 'Instagram · @demo_user')
}

describe('VariantDialog', () => {
  it('schedules a publication with its date', async () => {
    const api = mockApi({ ...accounts, 'POST /api/content/variants/': makeVariant() })
    const user = userEvent.setup()
    renderDialog()
    await pickAccount(user)
    await chooseOption(user, screen.getByLabelText('Estado'), 'Programada')
    fireEvent.change(screen.getByLabelText('Programada para'), { target: { value: '2026-11-10T09:00' } })
    await user.click(screen.getByRole('button', { name: 'Guardar' }))

    await waitFor(() =>
      expect(api.writes()).toEqual([
        {
          method: 'POST',
          url: '/api/content/variants/',
          body: { piece: 5, account: 3, status: 'scheduled', scheduled_at: '2026-11-10T09:00:00', published_at: null, url: '', caption: '' },
        },
      ]),
    )
  })

  it('shows the API validation error next to its field, in Spanish', async () => {
    mockApi({
      ...accounts,
      'POST /api/content/variants/': () => json({ published_at: ['A published variant requires a publication date.'] }, 400),
    })
    const user = userEvent.setup()
    renderDialog()
    await pickAccount(user)
    await chooseOption(user, screen.getByLabelText('Estado'), 'Publicada')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))

    const error = await screen.findByText('Una publicación publicada requiere fecha de publicación.')
    const field = screen.getByLabelText('Publicada el')
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(field.getAttribute('aria-describedby')).toContain(error.id)
    // The dialog stays open so the user can fix it, and no English message leaks to a toast.
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.queryByText(/requires a publication date/)).not.toBeInTheDocument()
  })

  it('shows errors that belong to no field as an alert, in Spanish', async () => {
    mockApi({
      ...accounts,
      'POST /api/content/variants/': () => json({ non_field_errors: ['The fields piece, account must make a unique set.'] }, 400),
    })
    const user = userEvent.setup()
    renderDialog()
    await pickAccount(user)
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await within(screen.getByRole('dialog')).findByText('Ya existe un registro con esos mismos datos.')).toBeInTheDocument()
    expect(within(screen.getByRole('dialog')).getByRole('alert')).toBeInTheDocument()
  })

  it('asks for an account first when the project has none', async () => {
    mockApi({ 'GET /api/content/accounts/': paginated([]) })
    renderDialog()
    expect(await screen.findByText(/Primero cree una cuenta/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled()
  })

  it('edits a publication showing its dates in the local zone', async () => {
    const api = mockApi({ ...accounts, 'PATCH /api/content/variants/9/': makeVariant() })
    const user = userEvent.setup()
    renderDialog(makeVariant({ id: 9, account: 3, status: 'published', published_at: '2026-11-06T17:30:00Z', caption: 'Hola' }) as unknown as PlatformVariant)
    await screen.findByDisplayValue('2026-11-06T14:30')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(api.writes()).toHaveLength(1))
    expect(api.writes()[0]).toMatchObject({ method: 'PATCH', url: '/api/content/variants/9/', body: { account: 3, status: 'published', published_at: '2026-11-06T14:30:00', caption: 'Hola' } })
  })
})
