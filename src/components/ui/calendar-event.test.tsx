import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderUI } from '../test/render';
import { CalendarEventChip } from './calendar-event';
import { CalendarAgenda } from './calendar-agenda';
import type { CalendarEvent } from './calendar-utils';
import { ViewerLocaleProvider, wallClockIn } from './viewer-locale';

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

const start = new Date(2026, 10, 16, 9, 0);
const event: CalendarEvent = {
  id: 'e1',
  title: 'Dynamic programming',
  start,
  end: new Date(2026, 10, 16, 10, 0),
  tone: 'data-2',
};

describe('CalendarEventChip', () => {
  it('draws planned events dashed and says "Planned" to screen readers', () => {
    renderUI(<CalendarEventChip event={{ ...event, variant: 'planned' }} onClick={() => {}} />);
    const chip = screen.getByRole('button');
    expect(chip).toHaveAttribute('data-variant', 'planned');
    expect(chip.className).toContain('border-dashed');
    expect(chip.getAttribute('aria-label')).toMatch(/Planned$/);
  });

  it('the variant prop overrides the event; solid by default', () => {
    const { rerender } = renderUI(<CalendarEventChip event={event} onClick={() => {}} />);
    expect(screen.getByRole('button')).toHaveAttribute('data-variant', 'solid');
    rerender(<CalendarEventChip event={event} variant="planned" onClick={() => {}} />);
    expect(screen.getByRole('button')).toHaveAttribute('data-variant', 'planned');
  });

  it('formats times with the viewer locale from the provider (not the device default)', () => {
    renderUI(
      <ViewerLocaleProvider locale="de-DE" timeZone="Europe/Berlin">
        <CalendarEventChip event={event} onClick={() => {}} />
      </ViewerLocaleProvider>,
    );
    expect(screen.getByRole('button').getAttribute('aria-label')).toContain('9:00 to 10:00');
    expect(screen.getByRole('button').getAttribute('aria-label')).not.toMatch(/\d\s?(am|pm)/i);
  });

  it('defaults to the app locale (en-IN, 12-hour) outside a provider', () => {
    renderUI(<CalendarEventChip event={event} onClick={() => {}} />);
    expect(screen.getByRole('button').getAttribute('aria-label')).toMatch(/9:00\s?am/i);
  });
});

describe('CalendarAgenda planned rows', () => {
  it('marks planned rows and shows the word "Planned"', () => {
    renderUI(<CalendarAgenda events={[{ ...event, variant: 'planned' }]} from={start} today={start} days={2} />);
    expect(screen.getByText('Planned')).toBeInTheDocument();
    expect(document.querySelector('[data-variant="planned"]')).not.toBeNull();
  });
});

describe('wallClockIn', () => {
  it('gives the wall clock of an instant in a zone as local fields', () => {
    const instant = new Date(Date.UTC(2026, 0, 1, 20, 30)); // 02:00 next day in Kolkata (UTC+5:30)
    const d = wallClockIn('Asia/Kolkata', instant);
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).toEqual([2026, 0, 2, 2, 0]);
  });

  it('falls back to the instant for an unknown zone instead of throwing', () => {
    const instant = new Date(2026, 0, 1, 8, 0);
    expect(wallClockIn('Not/AZone', instant).getTime()).toBe(instant.getTime());
  });
});
