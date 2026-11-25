import { translate } from '../i18n'
import { contentPaths } from '../paths'

/** The bell kinds the content module raises (see content/integrations/notifications.py). */
export const CONTENT_NOTIFICATION_KINDS = [
  'content_publication_due_today',
  'content_publication_overdue',
  'content_production_overdue',
] as const

export type ContentNotificationKind = (typeof CONTENT_NOTIFICATION_KINDS)[number]

/** The part of a bell row the module needs: structural, so the app's own types stay out of here. */
export interface ContentNotificationLike {
  kind: string
  content: { title: string; piece: number } | null
}

const MESSAGE_KEYS: Record<ContentNotificationKind, string> = {
  content_publication_due_today: 'notifications.publicationDueToday',
  content_publication_overdue: 'notifications.publicationOverdue',
  content_production_overdue: 'notifications.productionOverdue',
}

export function isContentNotification<T extends { kind: string }>(notification: T): notification is Extract<T, { kind: ContentNotificationKind }> {
  return (CONTENT_NOTIFICATION_KINDS as readonly string[]).includes(notification.kind)
}

/** Spanish text of the row, e.g. "Publicación atrasada: Reel de n8n". */
export function contentNotificationMessage(notification: ContentNotificationLike): string {
  const key = MESSAGE_KEYS[notification.kind as ContentNotificationKind]
  return translate(key ?? 'notifications.fallback', { title: notification.content?.title ?? '' })
}

/** Where the row leads: the piece page (publications and production both live there). */
export function contentNotificationTarget(notification: ContentNotificationLike): { to: string; title: string } {
  const content = notification.content
  return { to: content ? contentPaths.piece(content.piece) : contentPaths.overview, title: content?.title ?? '' }
}
