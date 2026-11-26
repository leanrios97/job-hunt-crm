import { describe, expect, it } from 'vitest'
import { moveSelection, triageCommand } from './triage'

const key = (k: string, extra: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean; target: unknown }> = {}) => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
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
