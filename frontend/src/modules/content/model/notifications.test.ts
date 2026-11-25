import { describe, expect, it } from 'vitest'
import '../i18n'
import {
  contentNotificationMessage,
  contentNotificationTarget,
  isContentNotification,
} from './notifications'

const row = (kind: string) => ({ kind, content: { title: 'Reel de n8n', piece: 8 } })

describe('content notifications', () => {
  it('recognises only the content kinds', () => {
    expect(isContentNotification({ kind: 'content_publication_overdue' })).toBe(true)
    expect(isContentNotification({ kind: 'content_production_overdue' })).toBe(true)
    expect(isContentNotification({ kind: 'stale_application' })).toBe(false)
    expect(isContentNotification({ kind: 'new_opportunities' })).toBe(false)
  })

  it.each([
    ['content_publication_due_today', 'Publicación para hoy: Reel de n8n'],
    ['content_publication_overdue', 'Publicación atrasada: Reel de n8n'],
    ['content_production_overdue', 'Producción atrasada: Reel de n8n'],
  ])('words %s in Spanish', (kind, text) => {
    expect(contentNotificationMessage(row(kind))).toBe(text)
  })

  it('links to the piece, or to the overview when the record is gone', () => {
    expect(contentNotificationTarget(row('content_publication_overdue'))).toEqual({ to: '/content/pieces/8', title: 'Reel de n8n' })
    expect(contentNotificationTarget({ kind: 'content_publication_overdue', content: null }).to).toBe('/content')
  })
})
