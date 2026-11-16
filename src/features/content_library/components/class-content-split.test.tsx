import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderUI } from '@/components/test/render';
import { setProgressAction } from '../actions';
import { ClassContentSplit, type SplitItem } from './class-content-split';

vi.mock('../actions', () => ({ setProgressAction: vi.fn(async () => ({ ok: true, data: { status: 'done' } })) }));

const item = (over: Partial<SplitItem>): SplitItem => ({
  id: 'cnt_1',
  type: 'notes',
  title: 'Graph traversals',
  dueAt: null,
  done: false,
  message: null,
  teacherName: 'Priya Sharma',
  href: '/learn/content/cnt_1',
  level: null,
  ...over,
});

describe('ClassContentSplit', () => {
  beforeEach(() => vi.mocked(setProgressAction).mockClear());

  it('opens the first unfinished item, switches on click and marks it complete', async () => {
    renderUI(
      <ClassContentSplit
        timeZone="Asia/Kolkata"
        items={[
          item({ id: 'cnt_a', title: 'Done notes', done: true }),
          item({ id: 'cnt_b', title: 'Practice set', type: 'practice', message: 'Try problem 2 first', href: '/learn/content/cnt_b' }),
        ]}
        bodies={{ cnt_a: <p>Body A</p>, cnt_b: <p>Body B</p> }}
      />,
    );
    expect(screen.getByText('Body B')).toBeTruthy();
    expect(screen.getByText(/Try problem 2 first/)).toBeTruthy();
    await waitFor(() => expect(setProgressAction).toHaveBeenCalledWith({ itemId: 'cnt_b', status: 'opened' }));
    expect(screen.getByRole('link', { name: 'Open full page' }).getAttribute('href')).toBe('/learn/content/cnt_b');

    fireEvent.click(screen.getByRole('button', { name: /Done notes/ }));
    expect(screen.getByText('Body A')).toBeTruthy();
    expect(screen.getByText(/Completed/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Practice set/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark as complete' }));
    await waitFor(() => expect(setProgressAction).toHaveBeenCalledWith({ itemId: 'cnt_b', status: 'done' }));
  });
});
