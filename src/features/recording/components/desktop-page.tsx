import 'server-only';
import { Page, PageHeader } from '@/components/ui';
import { CHANGELOG, latestRelease } from '@/lib/desktop/releases';
import { DesktopHome } from './desktop-home';

/** /teach/app: the app's own controls when opened inside it, the way to get it in a browser. */
export async function DesktopPage() {
  const release = await latestRelease();
  return (
    <Page>
      <PageHeader
        title="Desktop app"
        description="Debrief on your computer. It turns your class recordings into text right there, for free."
      />
      <DesktopHome changelog={CHANGELOG} latest={release?.version ?? null} />
    </Page>
  );
}
