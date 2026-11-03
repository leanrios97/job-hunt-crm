import { describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { makeProspect } from '../../test/fixtures'
import { availableActions, isFollowUpDue, nextActionLabel, prospectWho } from './logic'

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

describe('nextActionLabel', () => {
  it('translates the steps the backend suggests', async () => {
    expect(nextActionLabel('Follow up')).toBe('Follow up')
    await i18n.changeLanguage('es')
    expect(nextActionLabel('Follow up')).toBe('Hacer seguimiento')
    expect(nextActionLabel('Close if no reply')).toBe('Cerrar si no responde')
    expect(nextActionLabel('Answer the reply')).toBe('Responder el mensaje')
  })

  it('keeps a step the user typed as is', async () => {
    await i18n.changeLanguage('es')
    expect(nextActionLabel('Send the deck')).toBe('Send the deck')
  })
})

describe('isFollowUpDue', () => {
  it("uses the server's flags for open prospects only", () => {
    expect(isFollowUpDue(makeProspect({ next_action: 'Follow up', next_action_overdue: true }))).toBe(true)
    expect(isFollowUpDue(makeProspect({ next_action: 'Follow up', next_action_due_today: true }))).toBe(true)
    expect(isFollowUpDue(makeProspect({ next_action: 'Follow up' }))).toBe(false)
    expect(isFollowUpDue(makeProspect({ next_action: '', next_action_overdue: true }))).toBe(false)
    expect(
      isFollowUpDue(makeProspect({ status: 'closed', close_reason: 'no_reply', next_action: 'x', next_action_overdue: true })),
    ).toBe(false)
  })
})

describe('prospectWho', () => {
  it('names the contact at the company, or just the company', () => {
    expect(prospectWho('Jane Doe', 'Initech Labs')).toBe('Jane Doe @ Initech Labs')
    expect(prospectWho(null, 'Initech Labs')).toBe('Initech Labs')
  })
})
