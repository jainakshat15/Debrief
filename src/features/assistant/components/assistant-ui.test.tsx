import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderUI } from '@/components/test/render';
import type { ActionView, ChatMessage } from '../lib/types';
import { ActionCard, PlanCard, type ActionHandlers } from './action-card';
import { BotBubble } from './assistant-chat';

vi.mock('../actions', () => ({
  updateAssistantAction: vi.fn(),
  confirmAssistantAction: vi.fn(),
  cancelAssistantAction: vi.fn(),
  clearAssistantHistoryAction: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/teach' }));

function action(over: Partial<ActionView> = {}): ActionView {
  return {
    id: 'aac_1',
    tool: 'scheduling_schedule_class',
    feature: 'scheduling',
    title: 'Schedule a class',
    summary: 'Schedule “Graphs II” on 2026-11-18 at 18:00 (60 min)',
    details: [{ label: 'Batch', value: 'DSA Batch 7' }],
    status: 'proposed',
    input: { title: 'Graphs II' },
    fields: [{ path: 'title', label: 'Title', type: 'text', value: 'Graphs II', required: true }],
    error: null,
    link: null,
    messageId: 'amg_1',
    createdAt: new Date().toISOString(),
    ...over,
  };
}

function handlers(): ActionHandlers {
  return { onDo: vi.fn(), onCancel: vi.fn(), onSaved: vi.fn(), onOpen: vi.fn(), busy: new Set() };
}

describe('ActionCard', () => {
  it('says what will happen and offers Do it / Change / Cancel', async () => {
    const h = handlers();
    const { user } = renderUI(<ActionCard action={action()} handlers={h} />);
    expect(screen.getByRole('region', { name: 'Schedule a class' })).toBeTruthy();
    expect(screen.getByText('DSA Batch 7')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Do it' }));
    expect(h.onDo).toHaveBeenCalledOnce();
    await user.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.getByRole('textbox', { name: /Title/ })).toHaveProperty('value', 'Graphs II');
    // While changing, the card shows the form instead of Do it.
    expect(screen.queryByRole('button', { name: 'Do it' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
  });

  it('shows the outcome instead of buttons once settled', async () => {
    const h = handlers();
    const { user } = renderUI(
      <ActionCard action={action({ status: 'done', link: '/teach/classes/cls_1' })} handlers={h} />,
    );
    expect(screen.queryByRole('button', { name: 'Do it' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(h.onOpen).toHaveBeenCalledWith('/teach/classes/cls_1');
  });

  it('keeps a refused action open with the reason', () => {
    renderUI(
      <ActionCard
        action={action({ error: 'DSA Batch 7 already has a class at this time.' })}
        handlers={handlers()}
      />,
    );
    expect(screen.getByRole('status').textContent).toContain('already has a class');
    expect(screen.getByRole('button', { name: 'Do it' })).toBeTruthy();
  });
});

describe('PlanCard', () => {
  it('is a checklist with progress and Do all', async () => {
    const onDoAll = vi.fn();
    const steps = [action({ id: 'a1', status: 'done' }), action({ id: 'a2' }), action({ id: 'a3' })];
    const { user } = renderUI(
      <PlanCard actions={steps} handlers={handlers()} onDoAll={onDoAll} onCancelAll={vi.fn()} />,
    );
    expect(screen.getByText('1 of 3 done')).toBeTruthy();
    expect(screen.getByText(/Step 1 · Done/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Do all 2' }));
    expect(onDoAll).toHaveBeenCalledOnce();
  });
});

describe('BotBubble', () => {
  const base: ChatMessage = { id: 'm1', role: 'assistant', text: '', actions: [], tools: [], createdAt: '' };
  const props = {
    streaming: false,
    handlers: handlers(),
    onDoAll: vi.fn(),
    onCancelAll: vi.fn(),
    onRetry: vi.fn(),
  };

  it('explains a used-up AI budget without offering a retry', () => {
    renderUI(
      <BotBubble
        {...props}
        message={{
          ...base,
          error: { code: 'LIMIT_REACHED', message: 'You’ve used this month’s AI budget.' },
        }}
      />,
    );
    expect(screen.getByText('AI budget used up')).toBeTruthy();
    expect(screen.getByText('You’ve used this month’s AI budget.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('renders only in-app links from the answer and lists the tools it used', () => {
    renderUI(
      <BotBubble
        {...props}
        message={{
          ...base,
          text: 'See [Graphs II](/teach/classes/cls_1) and [this](https://evil.example).',
          tools: [{ id: 't1', label: 'Checking your calendar', status: 'done' }],
        }}
      />,
    );
    expect(screen.getByRole('link', { name: 'Graphs II' }).getAttribute('href')).toBe('/teach/classes/cls_1');
    expect(screen.queryByRole('link', { name: 'this' })).toBeNull();
    expect(screen.getByText('Checking your calendar')).toBeTruthy();
  });
});
