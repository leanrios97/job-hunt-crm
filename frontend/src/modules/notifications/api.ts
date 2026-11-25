import { http, type Id } from '../../shared/api'
import type { NotificationList } from './model/types'

export const listNotifications = () => http.get<NotificationList>('/notifications/')
export const markNotificationRead = (id: Id) => http.post(`/notifications/${id}/read/`, {})
export const dismissNotification = (id: Id) => http.post(`/notifications/${id}/dismiss/`, {})
export const markAllNotificationsRead = () => http.post('/notifications/read-all/', {})
