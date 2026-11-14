import { describe, expect, it } from 'vitest';
import { detectMeetingPlatform, isSupportedMeetingUrl } from './meeting-url';

describe('meeting URLs', () => {
  it.each([
    ['https://meet.google.com/abc-defg-hij', 'google_meet', true],
    ['https://meet.google.com/abc-defg-hij?authuser=1', 'google_meet', true],
    ['https://us02web.zoom.us/j/84512345678?pwd=abc', 'zoom', true],
    ['https://zoom.us/j/123456789', 'zoom', true],
    ['https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0', 'teams', true],
    ['https://teams.live.com/meet/9876543210', 'teams', true],
    ['https://acme.webex.com/meet/jdoe', 'webex', true],
    ['https://meet.google.com/', 'google_meet', false],
    ['https://example.com/meeting', 'other', false],
    ['not a url', 'other', false],
    ['http://meet.google.com/abc-defg-hij', 'google_meet', false],
  ] as const)('%s', (url, platform, supported) => {
    expect(detectMeetingPlatform(url)).toBe(platform);
    expect(isSupportedMeetingUrl(url)).toBe(supported);
  });
});
