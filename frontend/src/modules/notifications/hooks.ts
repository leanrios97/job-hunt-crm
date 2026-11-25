import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Id } from '../../shared/api'
import type { TranslationKey } from '../../shared/i18n'
import { dismissNotification, listNotifications, markAllNotificationsRead, markNotificationRead } from './api'
import { notificationKeys } from './keys'

/**
 * Notifications for the navbar bell. Listing also generates the due ones on the backend.
 * Application and event writes refresh it through the invalidation registry, so registering
 * contact clears the bell without waiting for the next poll.
 */
export function useNotifications() {
  return useQuery({
    queryKey: notificationKeys.all,
    queryFn: listNotifications,
    refetchInterval: 60_000,
  })
}

function useNotificationAction<V>(mutationFn: (vars: V) => Promise<unknown>, successMessage?: TranslationKey) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: () => qc.invalidateQueries({ queryKey: notificationKeys.all }),
    // Marking one as read happens on every click through, so only failures are reported.
    meta: { successMessage },
  })
}

export function useMarkNotificationRead() {
  return useNotificationAction((id: Id) => markNotificationRead(id))
}

export function useDismissNotification() {
  return useNotificationAction((id: Id) => dismissNotification(id), 'toasts.notificationDismissed')
}

export function useMarkAllNotificationsRead() {
  return useNotificationAction<void>(() => markAllNotificationsRead(), 'toasts.allNotificationsRead')
}
