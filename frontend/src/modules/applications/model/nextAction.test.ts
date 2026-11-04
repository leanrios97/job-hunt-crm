import { describe, expect, it } from 'vitest'
import { nextActionErrors } from './nextAction'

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
