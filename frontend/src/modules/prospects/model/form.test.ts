import { describe, expect, it } from 'vitest'
import { makeProspect } from '../../../test/fixtures'
import { EMPTY_PROSPECT_FORM, formLocks, fromProspect, toProspectPayload } from './form'

describe('prospect form', () => {
  it('round-trips a prospect through the form', () => {
    const prospect = makeProspect({ contact: 20, next_action: 'Follow up', next_action_due: '2026-11-10' })
    expect(toProspectPayload(fromProspect(prospect))).toMatchObject({
      company: 10,
      contact: 20,
      next_action: 'Follow up',
      next_action_due: '2026-11-10',
    })
  })

  it('sends null for no contact and no due date, and trims the next step', () => {
    expect(toProspectPayload({ ...EMPTY_PROSPECT_FORM, company: '3', next_action: '  Call  ' })).toMatchObject({
      company: 3,
      contact: null,
      next_action: 'Call',
      next_action_due: null,
    })
  })

  it('locks the company once converted and the next step once closed', () => {
    expect(formLocks(undefined)).toEqual({ companyLocked: false, closed: false })
    expect(formLocks(makeProspect({ application: 4 }))).toEqual({ companyLocked: true, closed: false })
    expect(formLocks(makeProspect({ status: 'closed', close_reason: 'no_reply' }))).toEqual({ companyLocked: false, closed: true })
  })
})
