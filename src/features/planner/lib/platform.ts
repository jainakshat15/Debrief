import { detectMeetingPlatform } from '@/lib/recall/meeting-url';
import type { PlanPlatform } from '../types';

/** The plan's video platform picker (pure, isomorphic): labels, link hints and validation. */

export const PLATFORM_OPTIONS: {
  value: PlanPlatform;
  label: string;
  placeholder: string;
  example: string;
}[] = [
  {
    value: 'google_meet',
    label: 'Google Meet',
    placeholder: 'https://meet.google.com/abc-defg-hij',
    example: 'https://meet.google.com/abc-defg-hij',
  },
  {
    value: 'zoom',
    label: 'Zoom',
    placeholder: 'https://zoom.us/j/1234567890',
    example: 'https://zoom.us/j/…',
  },
  {
    value: 'teams',
    label: 'Microsoft Teams',
    placeholder: 'https://teams.microsoft.com/l/meetup-join/…',
    example: 'https://teams.microsoft.com/l/meetup-join/…',
  },
  { value: 'other', label: 'Other link', placeholder: 'https://…', example: 'https://…' },
];

export function platformOption(p: PlanPlatform) {
  return PLATFORM_OPTIONS.find((o) => o.value === p) ?? PLATFORM_OPTIONS[0]!;
}

/** The platform to preselect for a plan: the saved one, else the one its link points at, else Google Meet. */
export function initialPlatform(
  saved: string | null | undefined,
  url: string | null | undefined,
): PlanPlatform {
  if (saved === 'google_meet' || saved === 'zoom' || saved === 'teams' || saved === 'other') return saved;
  if (url) {
    const d = detectMeetingPlatform(url);
    return d === 'webex' ? 'other' : d;
  }
  return 'google_meet';
}

/** What's wrong with the link for the chosen platform (null = fine; an empty link is fine — it's optional). */
export function meetingLinkProblem(platform: PlanPlatform, url: string): string | null {
  const v = url.trim();
  if (!v) return null;
  if (!/^https:\/\/\S+$/i.test(v)) return 'Paste a full https:// meeting link.';
  if (platform === 'other') return null;
  const opt = platformOption(platform);
  // The host decides (links vary: personal rooms, vanity URLs); the recording bot checks the full format itself.
  if (detectMeetingPlatform(v) !== platform) {
    return `That isn’t a ${opt.label} meeting link (like ${opt.example}). Paste the link from ${opt.label}, or pick another platform.`;
  }
  return null;
}
