/**
 * Public API of the notifications feature.
 *
 * - Features notify people with `notifyUsers()` (the platform `notify()` plus each person's preferences, dedupe and
 *   the data the bell needs to hide a notification when its feature is turned off). To reach students use
 *   `deliverToStudents()` from `@/features/student_portal` (portal vs email-only).
 * - Shell slot (agent P): `<NotificationsBell audience="teacher" | "student" />` is a server component that renders
 *   the bell with a live unread badge and its popover, or nothing when notifications are off / signed out. Wrap it
 *   in `<Suspense>`. `NotificationBellContent` is the popover body on its own (client component) if a shell wants to
 *   own the bell button. See docs/features/notifications.md.
 */
export { manifest } from './manifest';
export { NotificationsBell } from './components/bell-slot';
export { NotificationBellContent, NotificationBellLive, type BellSnapshot } from './components/bell';
export { notifyUsers, type NotifyUsersInput, type NotifyUsersResult } from './server/deliver';
export { bellSnapshot, markReadByKey, visibleUnreadCount, type InboxItem } from './server/inbox';
export {
  actionLabelOf,
  NOTIFICATION_TYPES,
  notificationTypeInfo,
  type NotificationCategory,
  type NotificationTypeInfo,
} from './catalog';
