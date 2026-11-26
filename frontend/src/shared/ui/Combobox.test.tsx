import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState, type FormEvent } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { Combobox } from './Combobox'
import { Drawer } from './Drawer'
import { Modal } from './Modal'

const CATEGORIES = ['Backend', 'Cloud', 'Languages', 'Lenguajes clásicos']

function Harness({ initial = '', suggestions = CATEGORIES, onSubmit = vi.fn() }: { initial?: string; suggestions?: string[]; onSubmit?: (v: string) => void }) {
  const [value, setValue] = useState(initial)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    onSubmit(value)
  }
  return (
    <form onSubmit={submit}>
      <label htmlFor="cat">Category</label>
      <Combobox id="cat" value={value} suggestions={suggestions} onValueChange={setValue} />
      <button type="submit">Save</button>
    </form>
  )
}

const input = () => screen.getByRole('combobox', { name: 'Category' })
const listbox = () => screen.queryByRole('listbox')
const optionNames = () => within(screen.getByRole('listbox')).getAllByRole('option').map((o) => o.textContent)
const activeOption = () => document.getElementById(input().getAttribute('aria-activedescendant') ?? '')

describe('Combobox', () => {
  it('is an editable combobox with list autocomplete, closed at first', () => {
    render(<Harness />)
    expect(input()).toHaveAttribute('aria-autocomplete', 'list')
    expect(input()).toHaveAttribute('aria-expanded', 'false')
    expect(listbox()).toBeNull()
  })

  it('keeps its combobox semantics over conflicting input props', () => {
    render(
      <>
        <label htmlFor="cat">Category</label>
        <Combobox id="cat" value="" suggestions={CATEGORIES} onValueChange={() => {}} type="email" aria-autocomplete="none" aria-expanded autoComplete="on" />
      </>,
    )
    expect(input()).toHaveAttribute('type', 'text')
    expect(input()).toHaveAttribute('aria-autocomplete', 'list')
    expect(input()).toHaveAttribute('aria-expanded', 'false')
    expect(input()).toHaveAttribute('autocomplete', 'off')
  })

  it('filters the suggestions while typing, ignoring case and accents', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.type(input(), 'LENG')
    expect(input()).toHaveAttribute('aria-expanded', 'true')
    expect(optionNames()).toEqual(['Lenguajes clásicos'])
    await user.clear(input())
    await user.type(input(), 'clasic')
    expect(optionNames()).toEqual(['Lenguajes clásicos'])
  })

  it('keeps free text that matches no suggestion, with the list closed', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<Harness onSubmit={onSubmit} />)
    await user.type(input(), 'Data')
    expect(listbox()).toBeNull()
    expect(input()).toHaveAttribute('aria-expanded', 'false')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(onSubmit).toHaveBeenCalledWith('Data')
  })

  it('opens every suggestion with ArrowDown and moves through them', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(input())
    await user.keyboard('{ArrowDown}')
    expect(optionNames()).toEqual(CATEGORIES)
    expect(activeOption()).toHaveTextContent('Backend')
    await user.keyboard('{ArrowDown}{ArrowDown}')
    expect(activeOption()).toHaveTextContent('Languages')
    await user.keyboard('{ArrowUp}')
    expect(activeOption()).toHaveTextContent('Cloud')
  })

  it('takes the active suggestion with Enter without submitting the form', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<Harness onSubmit={onSubmit} />)
    await user.type(input(), 'cl')
    await user.keyboard('{ArrowDown}{Enter}')
    expect(input()).toHaveValue('Cloud')
    expect(listbox()).toBeNull()
    expect(onSubmit).not.toHaveBeenCalled()
    // With the list closed, Enter submits as in any text field.
    await user.keyboard('{Enter}')
    expect(onSubmit).toHaveBeenCalledWith('Cloud')
  })

  it('closes the open list with Enter when no suggestion is active, without submitting the form', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    render(<Harness onSubmit={onSubmit} />)
    await user.type(input(), 'cl')
    expect(listbox()).not.toBeNull()
    await user.keyboard('{Enter}')
    expect(listbox()).toBeNull()
    expect(onSubmit).not.toHaveBeenCalled()
    expect(input()).toHaveValue('cl')
  })

  it('takes a suggestion on click and keeps the focus in the field', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.type(input(), 'b')
    await user.click(screen.getByRole('option', { name: 'Backend' }))
    expect(input()).toHaveValue('Backend')
    expect(input()).toHaveFocus()
    expect(listbox()).toBeNull()
  })

  it('closes with Escape without closing the dialog around it, and keeps the typed text', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(
      <Modal title="Edit" onClose={onClose}>
        <Harness />
      </Modal>,
    )
    await user.type(input(), 'c')
    expect(listbox()).not.toBeNull()
    await user.keyboard('{Escape}')
    expect(listbox()).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    expect(input()).toHaveValue('c')
  })

  it('keeps the focus in the field on a press inside the list outside an option (scrollbar, padding)', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.type(input(), 'a')
    // Not cancelled, the press would move the focus out of the field and the blur would close the list.
    expect(fireEvent.mouseDown(screen.getByRole('listbox'))).toBe(false)
  })

  it('closes with Escape without closing the drawer around it', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(
      <Drawer title="Edit" onClose={onClose}>
        <Harness />
      </Drawer>,
    )
    await user.type(input(), 'c')
    expect(listbox()).not.toBeNull()
    await user.keyboard('{Escape}')
    expect(listbox()).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    // With the list closed, Escape closes the drawer as usual.
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('closes when the focus leaves the field', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.type(input(), 'a')
    expect(listbox()).not.toBeNull()
    await user.tab()
    expect(listbox()).toBeNull()
  })

  it('does not suggest the exact value already typed as the only option', async () => {
    const user = userEvent.setup()
    render(<Harness initial="" />)
    await user.type(input(), 'Cloud')
    expect(listbox()).toBeNull()
  })
})
