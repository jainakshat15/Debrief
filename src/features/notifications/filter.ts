import type { NotificationCategory } from './catalog';

/** Filter used by the notifications page tabs (isomorphic). */
export function matchesFilterClient(item: { read: boolean; category: NotificationCategory }, filter: string): boolean {
  if (filter === 'all') return true;
  if (filter === 'unread') return !item.read;
  return item.category === filter;
}
