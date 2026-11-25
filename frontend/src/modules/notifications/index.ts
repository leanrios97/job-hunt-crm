// Public API of the notifications module: the navbar bell (due reminders and new opportunities).
import './keys' // registers what notification reads derive from

export { useNotifications } from './hooks'
export type { AppNotification, ApplicationNotification, NotificationList, ProspectNotification } from './model/types'
export { NotificationBell } from './ui/NotificationBell'
export { notificationKeys } from './keys'
