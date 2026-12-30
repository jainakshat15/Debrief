import { CHANGELOG, latestRelease } from '@/lib/desktop/releases';
import { DesktopAppSettings } from './components/app/desktop-app-settings';

/** Settings → Desktop app: updates and what is new; in a browser, the way to get it. */
export default async function DesktopAppSettingsSection() {
  const release = await latestRelease();
  return <DesktopAppSettings changelog={CHANGELOG} latest={release?.version ?? null} />;
}
