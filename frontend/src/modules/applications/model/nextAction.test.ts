import { describe, expect, it } from 'vitest'
import { nextActionErrors, nextActionUrgency } from './nextAction'

describe('nextActionErrors', () => {
  it('accepts both empty or both set, past dates included', () => {
    expect(nextActionErrors('', '')).toEqual({})
    expect(nextActionErrors('Call Ana', '2020-01-01')).toEqual({})
  })

  it('asks for the step when only a date is set', () => {
    expect(nextActionErrors('', '2026-11-05')).toEqual({ next_action: 'nextAction.actionRequired' })
  })

  it('asks for the date when only a step is set, ignoring blank text', () => {
    expect(nextActionErrors('Call Ana', '')).toEqual({ next_action_due: 'nextAction.dueRequired' })
    expect(nextActionErrors('   ', '2026-11-05')).toEqual({ next_action: 'nextAction.actionRequired' })
  })
})

describe('nextActionUrgency', () => {
  const step = { next_action: 'Call', next_action_overdue: false, next_action_due_today: false }

  it('is overdue before due today, from the backend flags', () => {
    expect(nextActionUrgency({ ...step, next_action_overdue: true, next_action_due_today: true })).toBe('overdue')
    expect(nextActionUrgency({ ...step, next_action_due_today: true })).toBe('today')
  })

  it('is null for a later step or no step at all', () => {
    expect(nextActionUrgency(step)).toBeNull()
    expect(nextActionUrgency({ ...step, next_action: '', next_action_overdue: true })).toBeNull()
  })
})
