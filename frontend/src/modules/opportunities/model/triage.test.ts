import { afterEach, describe, expect, it } from 'vitest'
import { moveSelection, triageCommand } from './triage'

const key = (k: string, extra: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean; repeat: boolean; target: unknown }> = {}) => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  repeat: false,
  target: document.body,
  ...extra,
})

describe('triageCommand', () => {
  it.each([
    ['j', 'next'],
    ['J', 'next'],
    ['k', 'prev'],
    ['p', 'apply'],
    ['g', 'save'],
    ['d', 'dismiss'],
    ['a', 'analyze'],
  ])('maps %s to %s', (k, command) => {
    expect(triageCommand(key(k))).toBe(command)
  })

  it('ignores other keys', () => {
    expect(triageCommand(key('x'))).toBeNull()
    expect(triageCommand(key('Enter'))).toBeNull()
  })

  it('leaves browser and OS shortcuts alone', () => {
    expect(triageCommand(key('p', { ctrlKey: true }))).toBeNull()
    expect(triageCommand(key('d', { metaKey: true }))).toBeNull()
    expect(triageCommand(key('a', { altKey: true }))).toBeNull()
  })

  it('never fires while the user types in a field', () => {
    for (const tag of ['input', 'textarea', 'select']) {
      expect(triageCommand(key('j', { target: document.createElement(tag) }))).toBeNull()
    }
    const editable = document.createElement('div')
    editable.setAttribute('contenteditable', 'true')
    expect(triageCommand(key('j', { target: editable }))).toBeNull()
  })

  it('stays quiet inside an open dialog', () => {
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    const button = document.createElement('button')
    dialog.append(button)
    expect(triageCommand(key('d', { target: button }))).toBeNull()
  })
})

describe('triageCommand safety', () => {
  afterEach(() => document.body.replaceChildren())

  it('ignores auto-repeat, so holding a key acts once', () => {
    expect(triageCommand({ ...key('p'), repeat: true })).toBeNull()
    expect(triageCommand({ ...key('j'), repeat: true })).toBeNull()
  })

  it.each(['combobox', 'listbox', 'menu', 'menuitem', 'textbox'])('stays quiet inside a %s widget', (role) => {
    const widget = document.createElement('div')
    widget.setAttribute('role', role)
    const inner = document.createElement('span')
    widget.append(inner)
    expect(triageCommand(key('g', { target: inner }))).toBeNull()
  })

  it('stays quiet while any menu is open on the page', () => {
    const menu = document.createElement('div')
    menu.setAttribute('role', 'menu')
    document.body.append(menu)
    expect(triageCommand(key('d'))).toBeNull()
  })
})

describe('moveSelection', () => {
  it('moves down and up within the list', () => {
    expect(moveSelection(0, 'next', 3)).toBe(1)
    expect(moveSelection(2, 'prev', 3)).toBe(1)
  })

  it('stops at both ends instead of wrapping', () => {
    expect(moveSelection(2, 'next', 3)).toBe(2)
    expect(moveSelection(0, 'prev', 3)).toBe(0)
  })

  it('stays at 0 on an empty list', () => {
    expect(moveSelection(0, 'next', 0)).toBe(0)
  })
})
