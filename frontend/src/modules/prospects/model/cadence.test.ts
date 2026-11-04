import { describe, expect, it } from 'vitest'
import { makeProspect } from '../../../test/fixtures'
import { availableActions, MANUAL_CLOSE_REASONS, needsDate, stepActions } from './cadence'

describe('availableActions', () => {
  it('follows the outreach cadence', () => {
    expect(availableActions(makeProspect({ status: 'researched' }))).toEqual(['markSent', 'close', 'convert'])
    expect(availableActions(makeProspect({ status: 'sent' }))).toEqual(['logFollowUp', 'gotReply', 'call', 'close', 'convert'])
    expect(availableActions(makeProspect({ status: 'follow_up_1' }))).toEqual(['logFollowUp', 'gotReply', 'call', 'close', 'convert'])
    expect(availableActions(makeProspect({ status: 'follow_up_2' }))).toEqual(['gotReply', 'call', 'close', 'convert'])
    expect(availableActions(makeProspect({ status: 'replied' }))).toEqual(['call', 'close', 'convert'])
    expect(availableActions(makeProspect({ status: 'call' }))).toEqual(['close', 'convert'])
  })

  it('still lets a closed prospect convert, unless it already has an application', () => {
    expect(availableActions(makeProspect({ status: 'closed', close_reason: 'not_now' }))).toEqual(['convert'])
    expect(availableActions(makeProspect({ status: 'closed', close_reason: 'converted', application: 3 }))).toEqual([])
  })
})

describe('needsDate', () => {
  it('asks for a date on every transition but not on converting', () => {
    expect(needsDate('markSent')).toBe(true)
    expect(needsDate('close')).toBe(true)
    expect(needsDate('convert')).toBe(false)
  })
})

describe('stepActions', () => {
  it('keeps the step buttons in cadence order, without close and convert', () => {
    expect(stepActions(['logFollowUp', 'gotReply', 'call', 'close', 'convert'])).toEqual(['logFollowUp', 'gotReply', 'call'])
    expect(stepActions(['convert'])).toEqual([])
  })
})

describe('MANUAL_CLOSE_REASONS', () => {
  it('leaves out converted, which only the conversion sets', () => {
    expect(MANUAL_CLOSE_REASONS).toEqual(['no_reply', 'not_now', 'not_interested'])
  })
})
