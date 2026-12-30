'use client';

import { useEffect, useState } from 'react';
import { Download, Laptop } from 'lucide-react';
import { Alert, Button, Card, CardBody, CardHeader, Link } from '@/components/ui';
import { fmtBytes } from '@/lib/desktop/bridge';

type Key = 'windows' | 'mac' | 'macIntel' | 'linux' | 'linuxDeb';
interface File {
  key: Key;
  label: string;
  needs: string;
  url: string;
  sizeBytes: number | null;
}

/** Chrome can say which chip a Mac has; Safari can't, and most Macs in use have an Apple chip. */
async function isIntelMac(): Promise<boolean> {
  const data = (navigator as { userAgentData?: { getHighEntropyValues(k: string[]): Promise<{ architecture?: string }> } }).userAgentData;
  return (await data?.getHighEntropyValues(['architecture']).catch(() => null))?.architecture === 'x86';
}

const FIRST_OPEN: Record<'windows' | 'mac' | 'linux', { title: string; steps: string[] }> = {
  windows: {
    title: 'Opening it the first time on Windows',
    steps: [
      'Open the file you downloaded.',
      'If Windows says “Windows protected your PC”, press “More info”, then “Run anyway”. Windows shows this for new apps it doesn’t know yet.',
      'Debrief installs in a few seconds and opens. Sign in with your usual account.',
    ],
  },
  mac: {
    title: 'Opening it the first time on a Mac',
    steps: [
      'Open the file you downloaded and drag Debrief into Applications.',
      'Open Debrief. macOS says it can’t check the app: press “Done”.',
      'Go to System Settings, then Privacy & Security, scroll down and press “Open Anyway” next to Debrief. You do this only once.',
    ],
  },
  linux: {
    title: 'Opening it the first time on Linux',
    steps: [
      'AppImage: right-click the file, choose Properties and allow it to run as a program, then open it.',
      'On Ubuntu and Debian you can install the .deb file instead: open it with your software app.',
      'The AppImage updates by itself. The .deb asks for your password when it updates.',
    ],
  },
};

export function DownloadApp({ files, version, system }: { files: File[]; version: string | null; system: 'windows' | 'mac' | 'linux' | null }) {
  const [main, setMain] = useState<Key | null>(system);
  useEffect(() => {
    if (system === 'mac') void isIntelMac().then((intel) => intel && setMain('macIntel'));
  }, [system]);
  const best = files.find((f) => f.key === main);
  const others = files.filter((f) => f !== best);
  const help = system ? [system] : (['windows', 'mac', 'linux'] as const);
  return (
    <div className="mx-auto grid w-full max-w-[760px] gap-6">
      {!version && (
        <Alert tone="info" title="Almost there">
          The app isn’t out yet, or we can’t reach the download server. Try again soon.
        </Alert>
      )}
      {!best && (
        <Alert tone="info" title="For computers">
          Debrief for desktop runs on Windows, Mac and Linux. Open this page on your computer to get it. On a phone, use
          this website.
        </Alert>
      )}
      {best && version && (
        <Card data-testid="download-main" data-system={best.key}>
          <CardBody className="grid justify-items-center gap-3 py-8 text-center">
            <Laptop aria-hidden className="size-8 text-accent-ink" />
            <Button asChild variant="primary" size="lg" iconLeft={<Download aria-hidden />}>
              <a href={best.url}>Download for {best.label}</a>
            </Button>
            <p className="text-small text-ink-3">
              Version {version}
              {best.sizeBytes ? ` · ${fmtBytes(best.sizeBytes)}` : ''} · {best.needs}
            </p>
            {main === 'mac' && <p className="text-small text-ink-3">Mac from 2020 or older? Take the Intel one below.</p>}
          </CardBody>
        </Card>
      )}
      {version && (
        <Card>
          <CardHeader titleAs="h2" title={best ? 'Other computers' : 'Downloads'} />
          <CardBody>
            <ul className="grid divide-y divide-line">
              {others.map((f) => (
                <li key={f.key} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <span className="grid">
                    <strong>{f.label}</strong>
                    <span className="text-small text-ink-3">
                      {f.needs}
                      {f.sizeBytes ? ` · ${fmtBytes(f.sizeBytes)}` : ''}
                    </span>
                  </span>
                  <Button asChild size="sm" iconLeft={<Download aria-hidden />}>
                    <a href={f.url} aria-label={`Download for ${f.label}`}>
                      Download
                    </a>
                  </Button>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}
      {help.map((s) => (
        <Card key={s}>
          <CardHeader titleAs="h2" title={FIRST_OPEN[s].title} />
          <CardBody>
            <ol className="grid list-decimal gap-2 pl-5 text-ink-2">
              {FIRST_OPEN[s].steps.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ol>
          </CardBody>
        </Card>
      ))}
      <p className="text-center text-small text-ink-3">
        The code is public on <Link href="https://github.com/jainakshat15/Debrief">GitHub</Link>. Built with the help of{' '}
        <Link href="/licences">open software and models</Link>.
      </p>
    </div>
  );
}
