import { screen, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'

/** The listbox a select's combobox controls (open it first). */
export function listboxOf(combobox: HTMLElement): HTMLElement {
  const id = combobox.getAttribute('aria-controls')
  const list = id ? document.getElementById(id) : null
  if (!list) throw new Error('The select is closed: open it before reading its options.')
  return list
}

/** Opens a select (if closed) and returns its listbox, to read or pick its options. */
export async function openSelect(user: UserEvent, combobox: HTMLElement): Promise<HTMLElement> {
  if (combobox.getAttribute('aria-expanded') !== 'true') await user.click(combobox)
  return listboxOf(combobox)
}

/** The options of a select, as their visible labels (opens it). */
export async function optionLabels(user: UserEvent, combobox: HTMLElement): Promise<string[]> {
  const list = await openSelect(user, combobox)
  return within(list)
    .getAllByRole('option')
    .map((o) => o.textContent ?? '')
}

/**
 * Picks an option of a custom select the way a user does: open the list, click the option.
 * The drop-in for user-event's `selectOptions(combobox, valueOrLabel)` on a native select.
 *
 * It matches the visible label first. Only when no label matches does it fall back to the
 * option's value (`data-value`): many options are database ids or catalog keys ("10",
 * "semi_senior") the user never sees, and the tests ported from native selects name them that
 * way. Prefer the label in new tests.
 */
export async function chooseOption(user: UserEvent, combobox: HTMLElement, valueOrLabel: string): Promise<void> {
  const list = await openSelect(user, combobox)
  const options = within(list).getAllByRole('option')
  const option =
    options.find((o) => (o.textContent ?? '').trim() === valueOrLabel) ??
    options.find((o) => o.getAttribute('data-value') === valueOrLabel)
  if (!option) {
    throw new Error(`No option "${valueOrLabel}" in ${options.map((o) => `"${o.textContent}"`).join(', ')}`)
  }
  await user.click(option)
}

/**
 * The value a custom select holds (what a native select's `.value` was). Not user-visible: use
 * it for ids and keys; for what the user sees, assert the trigger's text instead.
 */
export const selectValue = (combobox: HTMLElement) => combobox.getAttribute('data-value') ?? ''

export { screen }

/**
 * The options of a select, as their values (opens it). Values are ids and catalog keys the user
 * does not see; prefer `optionLabels` unless the test is about which keys are offered.
 */
export async function optionValues(user: UserEvent, combobox: HTMLElement): Promise<string[]> {
  const list = await openSelect(user, combobox)
  return within(list)
    .getAllByRole('option')
    .map((o) => o.getAttribute('data-value') ?? '')
}

/** The option groups of a select, as their labels and option labels (opens it). */
export async function optionGroups(user: UserEvent, combobox: HTMLElement): Promise<{ label: string; options: string[] }[]> {
  const list = await openSelect(user, combobox)
  return within(list)
    .getAllByRole('group')
    .map((group) => ({
      label: document.getElementById(group.getAttribute('aria-labelledby') ?? '')?.textContent ?? '',
      options: within(group)
        .getAllByRole('option')
        .map((o) => o.textContent ?? ''),
    }))
}

/**
 * Waits until a select offers an option (e.g. once its data has loaded), then closes it again.
 * Throws like `findByRole` when the option never appears.
 */
export async function waitForOption(user: UserEvent, combobox: HTMLElement, name: string): Promise<void> {
  const list = await openSelect(user, combobox)
  await within(list).findByRole('option', { name })
  await user.keyboard('{Escape}')
}

/** Whether a select offers an option with this label (opens it, then closes it). */
export async function hasOption(user: UserEvent, combobox: HTMLElement, name: string): Promise<boolean> {
  const list = await openSelect(user, combobox)
  const found = within(list).queryByRole('option', { name }) !== null
  await user.keyboard('{Escape}')
  return found
}
