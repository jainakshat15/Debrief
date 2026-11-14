import { describe, expect, it, vi } from 'vitest';
import type { ClassTab } from '@/lib/features/types';

const component: ClassTab['component'] = async () => ({ default: () => null });
const TABS: (ClassTab & { module: string })[] = [
  {
    id: 'scheduling.details',
    label: 'Details',
    order: 10,
    audience: 'teacher',
    component,
    module: 'scheduling',
  },
  {
    id: 'recording.recording',
    label: 'Recording',
    order: 20,
    audience: 'teacher',
    statuses: ['recording', 'processing', 'needs_review', 'ready', 'completed'],
    component,
    module: 'recording',
  },
  {
    id: 'summaries.summary',
    label: 'Summary',
    order: 30,
    audience: 'teacher',
    statuses: ['ready', 'completed'],
    component,
    module: 'summaries',
  },
];

vi.mock('@/features/registry', () => ({ getContributions: () => TABS }));

const { getClassTabs, pickClassTab, tabShowsForStatus } = await import('./class-tabs');

describe('class tabs: statuses filter', () => {
  it('shows tabs without a filter for every status, and filtered tabs only for their statuses', () => {
    const effective = new Set<never>();
    expect(getClassTabs(effective, 'teacher', { status: 'scheduled' }).map((t) => t.slug)).toEqual([
      'details',
    ]);
    expect(getClassTabs(effective, 'teacher', { status: 'processing' }).map((t) => t.slug)).toEqual([
      'details',
      'recording',
    ]);
    expect(getClassTabs(effective, 'teacher', { status: 'completed' }).map((t) => t.slug)).toEqual([
      'details',
      'recording',
      'summary',
    ]);
  });

  it('without a status every tab is listed (callers that do not know the class yet)', () => {
    expect(getClassTabs(new Set<never>(), 'teacher')).toHaveLength(3);
    expect(tabShowsForStatus(['ready'], undefined)).toBe(true);
    expect(tabShowsForStatus(undefined, 'cancelled')).toBe(true);
    expect(tabShowsForStatus(['ready'], 'cancelled')).toBe(false);
  });

  it('a requested tab hidden for this status falls back to the default', () => {
    const tabs = getClassTabs(new Set<never>(), 'teacher', { status: 'scheduled' });
    expect(pickClassTab(tabs, 'summary', true)?.slug).toBe('details');
  });
});
