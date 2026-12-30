import 'server-only';
import { headers } from 'next/headers';
import { DownloadApp } from './download-app';
import { DOWNLOADS, downloadUrl, latestRelease, systemOf, type DownloadKey } from '@/lib/desktop/releases';

export async function DownloadPanel() {
  const [release, head] = await Promise.all([latestRelease(), headers()]);
  const files = (Object.keys(DOWNLOADS) as DownloadKey[]).map((key) => ({
    key,
    ...DOWNLOADS[key],
    url: downloadUrl(key),
    sizeBytes: release?.sizes[DOWNLOADS[key].file] ?? null,
  }));
  return <DownloadApp files={files} version={release?.version ?? null} system={systemOf(head.get('user-agent') ?? '')} />;
}
