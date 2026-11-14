/** Meeting link helpers (pure, isomorphic). Values match the `meeting_platform` DB enum. */
export type DetectedMeetingPlatform = 'google_meet' | 'zoom' | 'teams' | 'webex' | 'other';

const SUPPORTED: { platform: Exclude<DetectedMeetingPlatform, 'other'>; re: RegExp }[] = [
  { platform: 'google_meet', re: /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}(?:[/?#].*)?$/i },
  {
    platform: 'zoom',
    re: /^https:\/\/(?:[\w-]+\.)*zoom(?:gov)?\.(?:us|com)\/(?:j|s|w|wc\/join|my)\/[\w.-]+(?:[/?#].*)?$/i,
  },
  { platform: 'teams', re: /^https:\/\/teams\.microsoft\.com\/(?:l\/meetup-join\/|meet\/)\S+$/i },
  { platform: 'teams', re: /^https:\/\/teams\.live\.com\/meet\/\S+$/i },
  { platform: 'webex', re: /^https:\/\/[\w-]+(?:\.[\w-]+)*\.webex\.com\/\S+$/i },
];

function parseUrl(url: string): URL | null {
  try {
    return new URL(url.trim());
  } catch {
    return null;
  }
}

/** Guesses the platform from the host (does not validate the full link). */
export function detectMeetingPlatform(url: string): DetectedMeetingPlatform {
  const parsed = parseUrl(url);
  if (!parsed) return 'other';
  const host = parsed.hostname.toLowerCase();
  if (host === 'meet.google.com') return 'google_meet';
  if (/(^|\.)zoom(gov)?\.(us|com)$/.test(host)) return 'zoom';
  if (host === 'teams.microsoft.com' || host === 'teams.live.com') return 'teams';
  if (/(^|\.)webex\.com$/.test(host)) return 'webex';
  return 'other';
}

/** True when the link is a meeting link a Recall bot can join (Google Meet, Zoom, Teams, Webex). */
export function isSupportedMeetingUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!parseUrl(trimmed)) return false;
  return SUPPORTED.some(({ re }) => re.test(trimmed));
}
