import 'server-only';
import changelog from '../../../desktop/changelog.json';
import { logger } from '@/lib/logger';

/** The newest desktop app on GitHub. File names never change, so these links always give the newest version. */
const LATEST = 'https://github.com/jainakshat15/Debrief/releases/latest/download';

export const DOWNLOADS = {
  windows: { label: 'Windows', file: 'Debrief-Windows.exe', needs: 'Windows 10 or 11, 64-bit' },
  mac: { label: 'Mac (Apple chip)', file: 'Debrief-Mac.dmg', needs: 'M1 or newer, macOS 12 or newer' },
  macIntel: {
    label: 'Mac (Intel)',
    file: 'Debrief-Mac-Intel.dmg',
    needs: 'Intel processor, macOS 12 or newer',
  },
  linux: { label: 'Linux', file: 'Debrief-Linux.AppImage', needs: 'Ubuntu 22.04 or newer, and most others' },
  linuxDeb: { label: 'Linux (.deb)', file: 'Debrief-Linux.deb', needs: 'Ubuntu and Debian' },
} as const;
export type DownloadKey = keyof typeof DOWNLOADS;

export const downloadUrl = (key: DownloadKey) => `${LATEST}/${DOWNLOADS[key].file}`;
export const CHANGELOG: { version: string; date: string; changes: string[] }[] = changelog;

export interface Release {
  version: string;
  /** Bytes per file name. */
  sizes: Record<string, number>;
}

/** null when nothing is released yet or GitHub doesn't answer. */
export async function latestRelease(): Promise<Release | null> {
  try {
    const res = await fetch(`${LATEST}/latest.json`, {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { version?: unknown; sizes?: unknown };
    if (typeof data.version !== 'string') return null;
    return { version: data.version, sizes: (data.sizes ?? {}) as Record<string, number> };
  } catch (error) {
    logger.warn({ err: error }, 'desktop: no answer about the latest release');
    return null;
  }
}

/** Which download fits the visitor. `null` on phones and unknown systems. */
export function systemOf(userAgent: string): 'windows' | 'mac' | 'linux' | null {
  if (/Android|iPhone|iPad|Mobile/i.test(userAgent)) return null;
  if (/Windows/i.test(userAgent)) return 'windows';
  if (/Macintosh|Mac OS X/i.test(userAgent)) return 'mac';
  if (/Linux|X11/i.test(userAgent) && !/CrOS/i.test(userAgent)) return 'linux';
  return null;
}
