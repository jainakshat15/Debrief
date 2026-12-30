'use client';

import { useState } from 'react';
import { Badge, Button, Card, CardBody, CardHeader } from '@/components/ui';

export interface ChangelogEntry {
  version: string;
  date: string;
  changes: string[];
}

const day = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

export function WhatsNew({ changelog, current }: { changelog: ChangelogEntry[]; current?: string }) {
  const [all, setAll] = useState(false);
  return (
    <Card>
      <CardHeader titleAs="h2" title="What’s new" />
      <CardBody className="grid gap-5">
        {changelog.slice(0, all ? undefined : 3).map((e) => (
          <section key={e.version} className="grid gap-2">
            <h3 className="flex flex-wrap items-center gap-2 text-h4">
              Version {e.version}
              <span className="text-small font-normal text-ink-3">{day(e.date)}</span>
              {e.version === current && <Badge tone="accent">Installed</Badge>}
            </h3>
            <ul className="grid list-disc gap-1 pl-5 text-small text-ink-2">
              {e.changes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </section>
        ))}
        {!all && changelog.length > 3 && (
          <Button size="sm" variant="ghost" className="justify-self-start" onClick={() => setAll(true)}>
            Show older versions
          </Button>
        )}
      </CardBody>
    </Card>
  );
}
