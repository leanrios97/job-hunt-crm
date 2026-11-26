import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState, type FormEvent } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { chooseOption, listboxOf, optionLabels, selectValue } from '../../test/select'
import { Modal } from './Modal'
import { Select, type SelectItem } from './Select'

const FRUITS: SelectItem[] = [
  { value: 'apple', label: 'Apple' },
  { value: 'banana', label: 'Banana' },
  { value: 'blueberry', label: 'Blueberry', disabled: true },
  { value: 'cherry', label: 'Cherry' },
  { value: 'damson', label: 'Damson' },
]

function Harness({ initial = 'banana', options = FRUITS, onChange = vi.fn(), ...rest }: { initial?: string; options?: SelectItem[]; onChange?: (v: string) => void; placeholder?: string; name?: string; disabled?: boolean }) {
  const [value, setValue] = useState(initial)
  return (
    <>
      <label htmlFor="fruit">Fruit</label>
      <Select
        id="fruit"
        value={value}
        options={options}
        onChange={(e) => {
          setValue(e.target.value)
          onChange(e.target.value)
        }}
        {...rest}
      />
      <button type="button">After</button>
    </>
  )
}

const combobox = () => screen.getByRole('combobox', { name: 'Fruit' })
const activeOption = () => document.getElementById(combobox().getAttribute('aria-activedescendant') ?? '')

describe('Select', () => {
  it('is a labelled, collapsed combobox showing the selected label', () => {
    render(<Harness />)
    expect(combobox()).toHaveAttribute('aria-expanded', 'false')
    expect(combobox()).toHaveAttribute('aria-haspopup', 'listbox')
    expect(combobox()).toHaveTextContent('Banana')
    expect(selectValue(combobox())).toBe('banana')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('opens on click with the selected option marked and active, and picks with a click', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<Harness onChange={onChange} />)
    await user.click(combobox())
    const list = screen.getByRole('listbox')
    expect(combobox()).toHaveAttribute('aria-expanded', 'true')
    expect(combobox()).toHaveAttribute('aria-controls', list.id)
    expect(within(list).getByRole('option', { name: 'Banana' })).toHaveAttribute('aria-selected', 'true')
    expect(activeOption()).toHaveTextContent('Banana')

    await user.click(within(list).getByRole('option', { name: 'Cherry' }))
    expect(onChange).toHaveBeenCalledWith('cherry')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(combobox()).toHaveTextContent('Cherry')
    expect(combobox()).toHaveFocus()
  })

  it.each(['{Enter}', ' ', '{Alt>}{ArrowDown}{/Alt}', '{ArrowDown}'])('opens with %s', async (keys) => {
    const user = userEvent.setup()
    render(<Harness />)
    combobox().focus()
    await user.keyboard(keys)
    expect(screen.getByRole('listbox')).toBeInTheDocument()
  })

  it('moves with the arrows, Home, End and the page keys, skipping disabled options', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    combobox().focus()
    await user.keyboard('{Enter}')
    await user.keyboard('{ArrowDown}')
    // Blueberry is disabled: the active option jumps to Cherry.
    expect(activeOption()).toHaveTextContent('Cherry')
    await user.keyboard('{ArrowUp}')
    expect(activeOption()).toHaveTextContent('Banana')
    await user.keyboard('{End}')
    expect(activeOption()).toHaveTextContent('Damson')
    await user.keyboard('{Home}')
    expect(activeOption()).toHaveTextContent('Apple')
    await user.keyboard('{PageDown}')
    expect(activeOption()).toHaveTextContent('Damson')
    await user.keyboard('{PageUp}')
    expect(activeOption()).toHaveTextContent('Apple')
  })

  it('chooses the active option with Enter and gives the focus back', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<Harness onChange={onChange} />)
    combobox().focus()
    await user.keyboard('{Enter}{ArrowDown}{Enter}')
    expect(onChange).toHaveBeenCalledWith('cherry')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(combobox()).toHaveFocus()
  })

  it('jumps to an option by typing its first letters', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    combobox().focus()
    await user.keyboard('{Enter}')
    await user.keyboard('da')
    expect(activeOption()).toHaveTextContent('Damson')
  })

  it('typing on the closed select opens it on the match', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    combobox().focus()
    await user.keyboard('c')
    expect(screen.getByRole('listbox')).toBeInTheDocument()
    expect(activeOption()).toHaveTextContent('Cherry')
  })

  it('ignores a click on a disabled option', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<Harness onChange={onChange} />)
    await user.click(combobox())
    const blueberry = screen.getByRole('option', { name: 'Blueberry' })
    expect(blueberry).toHaveAttribute('aria-disabled', 'true')
    await user.click(blueberry)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('closes with Escape without choosing, and returns the focus', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<Harness onChange={onChange} />)
    combobox().focus()
    await user.keyboard('{Enter}{ArrowDown}{Escape}')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(onChange).not.toHaveBeenCalled()
    expect(combobox()).toHaveFocus()
  })

  it('closes with Tab and on a click outside', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(combobox())
    await user.tab()
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'After' })).toHaveFocus()

    await user.click(combobox())
    await user.click(screen.getByRole('button', { name: 'After' }))
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('shows option groups as labelled groups', async () => {
    const user = userEvent.setup()
    render(
      <Harness
        initial=""
        placeholder="Pick one"
        options={[
          { label: 'Red', options: [{ value: 'cherry', label: 'Cherry' }] },
          { label: 'Yellow', options: [{ value: 'banana', label: 'Banana' }] },
        ]}
      />,
    )
    expect(combobox()).toHaveTextContent('Pick one')
    await user.click(combobox())
    const groups = screen.getAllByRole('group')
    expect(groups.map((g) => g.getAttribute('aria-labelledby') && document.getElementById(g.getAttribute('aria-labelledby')!)?.textContent)).toEqual(['Red', 'Yellow'])
    expect(within(groups[1]).getByRole('option', { name: 'Banana' })).toBeInTheDocument()
  })

  it('submits its value with a form through its name', () => {
    const { container } = render(<Harness name="fruit" />)
    expect(container.querySelector('input[name="fruit"]')).toHaveValue('banana')
  })

  it('does nothing while disabled', async () => {
    const user = userEvent.setup()
    render(<Harness disabled />)
    expect(combobox()).toBeDisabled()
    await user.click(combobox())
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('works with the test helpers by label or by value', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<Harness onChange={onChange} />)
    expect(await optionLabels(user, combobox())).toEqual(['Apple', 'Banana', 'Blueberry', 'Cherry', 'Damson'])
    await user.keyboard('{Escape}')
    await chooseOption(user, combobox(), 'Damson')
    await chooseOption(user, combobox(), 'apple')
    expect(onChange.mock.calls).toEqual([['damson'], ['apple']])
  })

  it('flips above the trigger when there is no room below', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    vi.spyOn(combobox(), 'getBoundingClientRect').mockReturnValue({ top: 700, bottom: 736, left: 10, right: 210, width: 200, height: 36, x: 10, y: 700, toJSON: () => ({}) })
    const height = window.innerHeight
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 760 })
    await user.click(combobox())
    expect(listboxOf(combobox())).toHaveAttribute('data-placement', 'top')
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: height })
  })

  it('closes with Escape inside a dialog without closing the dialog', async () => {
    const onClose = vi.fn()
    const user = userEvent.setup()
    render(
      <Modal title="Edit" onClose={onClose}>
        <Harness />
      </Modal>,
    )
    await user.click(combobox())
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalled()
  })

  it('picks inside a dialog without the click counting as outside the dialog', async () => {
    const onClose = vi.fn()
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(
      <Modal title="Edit" onClose={onClose}>
        <Harness onChange={onChange} />
      </Modal>,
    )
    await chooseOption(user, combobox(), 'Cherry')
    expect(onChange).toHaveBeenCalledWith('cherry')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('follows the page when it scrolls', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const rect = vi.spyOn(combobox(), 'getBoundingClientRect')
    rect.mockReturnValue({ top: 100, bottom: 136, left: 10, right: 210, width: 200, height: 36, x: 10, y: 100, toJSON: () => ({}) })
    await user.click(combobox())
    expect(listboxOf(combobox()).style.top).toBe('140px')
    rect.mockReturnValue({ top: 50, bottom: 86, left: 10, right: 210, width: 200, height: 36, x: 10, y: 50, toJSON: () => ({}) })
    act(() => {
      fireEvent.scroll(window)
    })
    expect(listboxOf(combobox()).style.top).toBe('90px')
  })
})

describe('Select review fixes', () => {
  it('lets the user scroll the open list without snapping back to the active option', async () => {
    const scrollIntoView = vi.fn()
    Element.prototype.scrollIntoView = scrollIntoView
    const many: SelectItem[] = Array.from({ length: 40 }, (_, i) => ({ value: `v${i}`, label: `Option ${i}` }))
    const user = userEvent.setup()
    render(<Harness initial="v0" options={many} />)
    await user.click(combobox())
    const list = listboxOf(combobox())
    scrollIntoView.mockClear()
    list.scrollTop = 300
    act(() => {
      fireEvent.scroll(list)
      fireEvent.wheel(list)
    })
    expect(scrollIntoView).not.toHaveBeenCalled()
    expect(list.scrollTop).toBe(300)
    // Moving with the keyboard still brings the active option into view.
    await user.keyboard('{ArrowDown}')
    expect(scrollIntoView).toHaveBeenCalledTimes(1)
  })

  it('blocks a form submit while a required select is empty and flags it', async () => {
    const onSubmit = vi.fn((e: FormEvent) => e.preventDefault())
    const user = userEvent.setup()
    function Form() {
      const [value, setValue] = useState('')
      return (
        <form onSubmit={onSubmit}>
          <label htmlFor="fruit">Fruit</label>
          <Select id="fruit" required placeholder="Pick one" value={value} options={FRUITS} onValueChange={setValue} />
          <button type="submit">Send</button>
        </form>
      )
    }
    render(<Form />)
    const form = combobox().closest('form')!
    expect(form.checkValidity()).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(onSubmit).not.toHaveBeenCalled()
    expect(combobox()).toHaveAttribute('aria-invalid', 'true')
    expect(combobox()).toHaveFocus()

    await chooseOption(user, combobox(), 'Cherry')
    expect(form.checkValidity()).toBe(true)
    expect(combobox()).not.toHaveAttribute('aria-invalid', 'true')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('closes when it becomes disabled while open, without focusing the disabled trigger', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<Harness />)
    await user.click(combobox())
    expect(screen.getByRole('listbox')).toBeInTheDocument()
    const focus = vi.spyOn(combobox(), 'focus')
    rerender(<Harness disabled />)
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(combobox()).toHaveAttribute('aria-expanded', 'false')
    // Closing never pushes the focus onto the now-disabled trigger.
    expect(focus).not.toHaveBeenCalled()
  })
})
