'use client';

import { useState } from 'react';
import { Card, CardHeader, InfoTip, Switch, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { saveDailyDigestAction, savePreferenceAction } from '../actions';

export interface PreferenceLine {
  type: string;
  label: string;
  inApp: boolean;
  email: boolean;
}

/** Per-type in-app / email choices plus the daily digest. Changes save straight away. */
export function PreferencesForm({ lines: initial, dailyDigest: initialDigest }: { lines: PreferenceLine[]; dailyDigest: boolean }) {
  const [lines, setLines] = useState(initial);
  const [digest, setDigest] = useState(initialDigest);
  const save = useAction(savePreferenceAction);
  const saveDigest = useAction(saveDailyDigestAction);

  const update = async (type: string, patch: Partial<Pick<PreferenceLine, 'inApp' | 'email'>>) => {
    const line = lines.find((l) => l.type === type);
    if (!line) return;
    const next = { ...line, ...patch };
    setLines((prev) => prev.map((l) => (l.type === type ? next : l)));
    const r = await save.execute({ type, inApp: next.inApp, email: next.email });
    if (r.ok) toast.success('Notification settings saved');
    else setLines((prev) => prev.map((l) => (l.type === type ? line : l)));
  };

  return (
    <Card id="preferences" className="scroll-mt-20">
      <CardHeader
        title="Notification settings"
        description="Choose what shows in the bell and what we email you straight away."
        info="Anything you don't get by email straight away is included in the daily digest (if it's on and you haven't read it yet)."
      />
      <div className="grid gap-4">
        <Switch
          labelPosition="start"
          label="Daily digest email"
          description="One email around 6 PM with everything you haven’t read yet, grouped by type."
          checked={digest}
          disabled={saveDigest.isPending}
          onCheckedChange={async (v) => {
            setDigest(v);
            const r = await saveDigest.execute({ dailyDigest: v });
            if (r.ok) toast.success(v ? 'Daily digest turned on' : 'Daily digest turned off');
            else setDigest(!v);
          }}
        />
        {lines.length === 0 ? (
          <p className="text-small text-ink-3">Nothing to set up yet: notifications come from the features you use.</p>
        ) : (
          <TableContainer>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tell me when…</TableHead>
                  <TableHead align="center">
                    <span className="inline-flex items-center gap-1">
                      In the app <InfoTip label="About in-app">Shows in the bell and on this page.</InfoTip>
                    </span>
                  </TableHead>
                  <TableHead align="center">
                    <span className="inline-flex items-center gap-1">
                      Email now <InfoTip label="About email">Sends an email as soon as it happens.</InfoTip>
                    </span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lines.map((l) => (
                  <TableRow key={l.type}>
                    <TableCell>{l.label}</TableCell>
                    <TableCell align="center">
                      <Switch
                        aria-label={`${l.label}: in the app`}
                        size="sm"
                        checked={l.inApp}
                        onCheckedChange={(v) => void update(l.type, { inApp: v })}
                      />
                    </TableCell>
                    <TableCell align="center">
                      <Switch
                        aria-label={`${l.label}: email now`}
                        size="sm"
                        checked={l.email}
                        onCheckedChange={(v) => void update(l.type, { email: v })}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </div>
    </Card>
  );
}
