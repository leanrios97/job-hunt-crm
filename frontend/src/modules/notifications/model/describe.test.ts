import { describe, expect, it } from 'vitest'
import i18n from '../../../shared/i18n'
import { makeNextActionNotification, makeNotification, makeProspectNotification } from '../../../test/fixtures'
import { notificationMessage, notificationTarget } from './describe'

const t = i18n.t.bind(i18n)

describe('notificationTarget', () => {
  it('links an application notification to the application, titled with its position and company', () => {
    expect(notificationTarget(t, makeNotification())).toEqual({ to: '/applications/1', title: 'Backend Engineer @ Acme' })
  })

  it('links a prospect notification to the prospect', () => {
    const n = makeProspectNotification()
    expect(notificationTarget(t, n).to).toBe(`/prospects/${n.prospect.id}`)
  })

  it('links the daily search to the opportunities inbox', () => {
    const n = { ...makeNotification(), kind: 'new_opportunities', application: null, prospect: null, count: 3 } as never
    expect(notificationTarget(t, n).to).toBe('/opportunities')
  })
})

describe('notificationMessage', () => {
  it('counts the days of silence for a stale application', () => {
    expect(notificationMessage(t, makeNotification())).toContain('15')
  })

  it('says a next step is overdue, then due today, from the flags the server sent', () => {
    const overdue = notificationMessage(t, makeNextActionNotification({}, 'overdue'))
    const today = notificationMessage(t, makeNextActionNotification({}, 'today'))
    expect(overdue).not.toBe(today)
    expect(today).toContain(t('notifications.dueToday'))
  })
})
