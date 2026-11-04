import { describe, expect, it } from 'vitest'
import { nextStepUrgency } from './nextStep'

describe('nextStepUrgency', () => {
  const step = { next_action: 'Call', next_action_overdue: false, next_action_due_today: false }

  it('is overdue before due today, from the backend flags', () => {
    expect(nextStepUrgency({ ...step, next_action_overdue: true, next_action_due_today: true })).toBe('overdue')
    expect(nextStepUrgency({ ...step, next_action_due_today: true })).toBe('today')
  })

  it('is null for a later step or no step at all', () => {
    expect(nextStepUrgency(step)).toBeNull()
    expect(nextStepUrgency({ ...step, next_action: '', next_action_overdue: true })).toBeNull()
  })
})
