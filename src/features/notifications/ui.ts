/**
 * UI entry of the notifications feature (components). Server code, jobs and scripts import `@/features/notifications`
 * instead, which never loads React components.
 */
export { NotificationsBell } from './components/bell-slot';
export { NotificationBellContent, NotificationBellLive, type BellSnapshot } from './components/bell';
